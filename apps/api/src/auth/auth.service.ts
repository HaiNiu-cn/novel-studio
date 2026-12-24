import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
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
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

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
    if (!user || !passwordMatches) throw new UnauthorizedException("邮箱或密码错误");
    return this.issueToken({
      id: user.id, email: user.email, displayName: user.displayName,
      tokenVersion: user.tokenVersion, createdAt: user.createdAt,
    }, metadata);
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
    if (!rotated) throw new UnauthorizedException("刷新凭据已被使用，请重新登录");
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
