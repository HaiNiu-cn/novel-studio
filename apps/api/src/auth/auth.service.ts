import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import { hash, compare } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

// Use the same bcrypt work factor for unknown accounts to reduce account-enumeration
// timing differences. The promise is shared so the dummy hash is computed only once.
const DUMMY_PASSWORD_HASH = hash("novel-studio-invalid-account-password", 12);

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async register(input: RegisterDto) {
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
    return this.issueToken(user);
  }

  async login(input: LoginDto) {
    if (Buffer.byteLength(input.password, "utf8") > 72) {
      throw new UnauthorizedException("邮箱或密码错误");
    }

    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordHash = user?.passwordHash ?? await DUMMY_PASSWORD_HASH;
    const passwordMatches = await compare(input.password, passwordHash);
    if (!user || !passwordMatches) {
      throw new UnauthorizedException("邮箱或密码错误");
    }
    return this.issueToken({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      tokenVersion: user.tokenVersion,
      createdAt: user.createdAt,
    });
  }

  async logout(userId: string) {
    await this.prisma.user.updateMany({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    return { success: true };
  }

  private async issueToken(user: {
    id: string;
    email: string;
    displayName: string | null;
    tokenVersion: number;
    createdAt: Date;
  }) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      ver: user.tokenVersion,
    });
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: "15m",
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        createdAt: user.createdAt,
      },
    };
  }
}
