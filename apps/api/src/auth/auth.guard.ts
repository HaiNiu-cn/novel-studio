import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";

export interface AuthenticatedRequest extends Request {
  user: { sub: string; email: string };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("请先登录");

    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; email: string }>(token);
      if (!payload.sub || !payload.email) throw new Error("Invalid token payload");
      request.user = payload;
      return true;
    } catch {
      throw new UnauthorizedException("登录状态已失效，请重新登录");
    }
  }
}
