import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import { hash, compare } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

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
        select: { id: true, email: true, displayName: true, createdAt: true },
      });
    } catch (error) {
      // The pre-check improves the common response, but the unique index is
      // authoritative when two registration requests race.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("该邮箱已注册");
      }
      throw error;
    }
    return this.issueToken(user);
  }

  async login(input: LoginDto) {
    // bcrypt only incorporates the first 72 UTF-8 bytes. Reject longer input
    // rather than allowing distinct passwords to compare as the same value.
    if (Buffer.byteLength(input.password, "utf8") > 72) {
      throw new UnauthorizedException("邮箱或密码错误");
    }

    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !(await compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException("邮箱或密码错误");
    }
    return this.issueToken({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
    });
  }

  private async issueToken(user: { id: string; email: string; displayName: string | null; createdAt: Date }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email });
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: "15m",
      user,
    };
  }
}
