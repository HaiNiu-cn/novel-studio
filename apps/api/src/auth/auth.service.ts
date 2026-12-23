import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { hash, compare } from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async register(input: RegisterDto) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException("该邮箱已注册");

    const passwordHash = await hash(input.password, 12);
    const user = await this.prisma.user.create({
      data: { email, passwordHash, displayName: input.displayName?.trim() || null },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });
    return this.issueToken(user);
  }

  async login(input: LoginDto) {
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
