import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";

type AccessTokenPayload = { sub: string; email: string; ver?: number; sid?: string };

export interface AuthenticatedRequest extends Request {
  user: { sub: string; email: string };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("请先登录");

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException("登录状态已失效，请重新登录");
    }

    if (
      !payload ||
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.email !== "string" ||
      !payload.email ||
      (payload.ver !== undefined && (!Number.isInteger(payload.ver) || payload.ver < 0)) ||
      (payload.sid !== undefined && (typeof payload.sid !== "string" || !payload.sid))
    ) {
      throw new UnauthorizedException("登录状态已失效，请重新登录");
    }

    // Missing ver is treated as version 0 for a 15-minute migration window so
    // already-issued tokens remain valid until logout or natural expiration.
    const tokenVersion = payload.ver ?? 0;
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { tokenVersion: true },
    });
    if (!user || user.tokenVersion !== tokenVersion) {
      throw new UnauthorizedException("登录状态已失效，请重新登录");
    }

    if (payload.sid) {
      const session = await this.prisma.session.findFirst({
        where: { id: payload.sid, userId: payload.sub, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!session) throw new UnauthorizedException("登录会话已失效，请重新登录");
    }

    request.user = { sub: payload.sub, email: payload.email };
    return true;
  }
}
