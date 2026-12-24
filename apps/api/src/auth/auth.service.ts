import { BadRequestException, ConflictException, Injectable, Optional, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { SecurityAlertService } from "../security/security-alert.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

// Use the same bcrypt work factor for unknown accounts to reduce account-enumeration
// timing differences. The promise is shared so the dummy hash is computed only once.
const DUMMY_PASSWORD_HASH = hash("novel-studio-invalid-account-password", 12);
const REFRESH_SESSION_DAYS = 30;

type SessionMetadata = { userAgent?: string; ipAddress?: string };

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Optional() private readonly securityAlerts?: SecurityAlertService,
  ) {}

  async register(input: RegisterDto, metadata: SessionMetadata = {}) {
    if (Buffer.byteLength(input.password, "utf8") > 72) {
      throw new BadRequestException("密码 UTF-8 编码后不能超过 72 字节");
    }
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException("该邮箱已注册");
    const passwordHash = await hash(input.password, 12);
    let user;
    try {
      user = await this.prisma.user.create({
        data: { email, passwordHash, displayName: input.displayName?.trim() || null },
        select: { id: true, email: true, displayName: true, tokenVersion: true, createdAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("该邮箱已注册");
      }
      throw error;
    }
    return this.issueToken(user, metadata);
  }

  async login(input: LoginDto, metadata: SessionMetadata = {}) {
    if (Buffer.byteLength(input.password, "utf8") > 72) throw new UnauthorizedException("邮箱或密码错误");
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordHash = user?.passwordHash ?? await DUMMY_PASSWORD_HASH;
    const passwordMatches = await compare(input.password, passwordHash);
    if (!user || !passwordMatches) {
      void this.securityAlerts?.emit("AUTH_LOGIN_FAILED", {
        ipAddress: metadata.ipAddress ?? null,
        emailFingerprint: createHash("sha256").update(email).digest("hex").slice(0, 16),
      }, false);
      throw new UnauthorizedException("邮箱或密码错误");
    }
    return this.issueToken({
      id: user.id, email: user.email, displayName: user.displayName,
      tokenVersion: user.tokenVersion, createdAt: user.createdAt,
    }, metadata);
  }

  async requestPasswordReset(emailInput: string) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    const publicUrl = process.env.APP_PUBLIC_URL;
    if (!apiKey || !from || !publicUrl) {
      throw new ServiceUnavailableException("账户恢复邮件服务尚未配置");
    }
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
    if (!user) return { success: true, message: "如果该邮箱已注册，你将收到一封账户恢复邮件。" };

    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashRefreshToken(token);
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60 * 1000) },
    });
    const resetUrl = new URL("/reset-password", publicUrl);
    resetUrl.searchParams.set("token", token);
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [user.email], subject: "重置 Novel Studio 账户密码",
          html: `<p>我们收到了重置密码的请求。</p><p><a href="${resetUrl.toString()}">设置新密码</a></p><p>此链接将在 30 分钟后失效。如果不是你本人操作，请忽略此邮件。</p>`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("email provider rejected request");
    } catch {
      await this.prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      throw new ServiceUnavailableException("账户恢复邮件暂时无法发送，请稍后重试");
    }
    return { success: true, message: "如果该邮箱已注册，你将收到一封账户恢复邮件。" };
  }

  async resetPassword(token: string, password: string) {
    if (Buffer.byteLength(password, "utf8") > 72) throw new BadRequestException("密码 UTF-8 编码后不能超过 72 字节");
    if (password.length < 8) throw new BadRequestException("密码至少需要 8 位字符");
    const tokenHash = hashRefreshToken(token);
    const reset = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    const now = new Date();
    if (!reset || reset.usedAt || reset.expiresAt <= now) {
      throw new BadRequestException("账户恢复链接无效或已过期，请重新申请");
    }
    const passwordHash = await hash(password, 12);
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({
        where: { id: reset.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      await tx.session.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: reset.userId, usedAt: null },
        data: { usedAt: now },
      });
      return true;
    });
    if (!updated) throw new BadRequestException("账户恢复链接无效或已过期，请重新申请");
    return { success: true, message: "密码已重置，请使用新密码登录。" };
  }

  async refresh(refreshToken: string, metadata: SessionMetadata = {}) {
    const tokenHash = hashRefreshToken(refreshToken);
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: { select: { id: true, email: true, displayName: true, tokenVersion: true, createdAt: true } } },
    });
    if (!session) throw new UnauthorizedException("刷新凭据无效，请重新登录");

    const now = new Date();
    if (session.revokedAt || session.expiresAt <= now) {
      // Reuse of a rotated token revokes the whole token family, preventing a
      // stolen old refresh token from silently coexisting with the new session.
      if (session.revokedAt) {
        if (now.getTime() - session.revokedAt.getTime() < 30_000) {
          throw new ConflictException("会话刷新正在处理，请重试");
        }
        await this.prisma.$transaction([
          this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: now } }),
          this.prisma.user.updateMany({ where: { id: session.userId }, data: { tokenVersion: { increment: 1 } } }),
        ]);
        void this.securityAlerts?.emit("AUTH_REFRESH_TOKEN_REUSE", {
          userId: session.userId,
          ipAddress: metadata.ipAddress ?? null,
        });
      } else {
        await this.prisma.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: now } });
      }
      throw new UnauthorizedException("刷新凭据已失效，请重新登录");
    }

    const nextToken = randomBytes(32).toString("base64url");
    const nextHash = hashRefreshToken(nextToken);
    const expiresAt = new Date(now.getTime() + REFRESH_SESSION_DAYS * 24 * 60 * 60 * 1000);
    const rotated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.session.updateMany({
        where: { id: session.id, refreshTokenHash: tokenHash, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now, lastUsedAt: now },
      });
      if (claimed.count !== 1) return false;
      const nextSession = await tx.session.create({
        data: {
          userId: session.userId, refreshTokenHash: nextHash, familyId: session.familyId,
          userAgent: metadata.userAgent?.slice(0, 500) ?? session.userAgent,
          ipAddress: metadata.ipAddress?.slice(0, 64) ?? session.ipAddress,
          expiresAt,
        },
        select: { id: true },
      });
      return nextSession.id;
    });
    if (!rotated) throw new ConflictException("会话刷新正在处理，请重试");
    const accessToken = await this.signAccessToken(session.user, rotated);
    return {
      accessToken, refreshToken: nextToken, tokenType: "Bearer", expiresIn: "15m",
      refreshExpiresIn: REFRESH_SESSION_DAYS * 24 * 60 * 60,
      user: { id: session.user.id, email: session.user.email, displayName: session.user.displayName, createdAt: session.user.createdAt },
    };
  }

  async listSessions(userId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: "desc" },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return sessions;
  }

  async revokeSession(userId: string, sessionId: string) {
    const result = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new UnauthorizedException("会话不存在或已失效");
    return { success: true };
  }

  async logout(userId: string) {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.user.updateMany({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
    ]);
    return { success: true };
  }

  private async issueToken(user: {
    id: string; email: string; displayName: string | null; tokenVersion: number; createdAt: Date;
  }, metadata: SessionMetadata = {}) {
    const refreshToken = randomBytes(32).toString("base64url");
    const session = await this.prisma.session.create({
      data: {
        userId: user.id, refreshTokenHash: hashRefreshToken(refreshToken),
        familyId: randomBytes(16).toString("hex"),
        userAgent: metadata.userAgent?.slice(0, 500) ?? null,
        ipAddress: metadata.ipAddress?.slice(0, 64) ?? null,
        expiresAt: new Date(Date.now() + REFRESH_SESSION_DAYS * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    });
    const accessToken = await this.signAccessToken(user, session.id);
    return {
      accessToken, refreshToken, tokenType: "Bearer", expiresIn: "15m",
      refreshExpiresIn: REFRESH_SESSION_DAYS * 24 * 60 * 60,
      user: { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt },
    };
  }

  private signAccessToken(user: { id: string; email: string; tokenVersion: number }, sessionId: string) {
    return this.jwt.signAsync({ sub: user.id, email: user.email, ver: user.tokenVersion, sid: sessionId });
  }
}
