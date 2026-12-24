import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";

type BridgeRequest = Request & { bridge?: { id: string; ownerId: string } };

@Injectable()
export class BridgeGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<BridgeRequest>();
    const supplied = request.headers["x-bridge-token"];
    const token = Array.isArray(supplied) ? supplied[0] : supplied;
    if (!token || token.length < 32 || token.length > 256) throw new UnauthorizedException("Bridge 凭据无效");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const bridge = await this.prisma.bridge.findUnique({
      where: { tokenHash },
      select: { id: true, ownerId: true, revokedAt: true },
    });
    if (!bridge || bridge.revokedAt) throw new UnauthorizedException("Bridge 凭据无效或已撤销");
    const touched = await this.prisma.bridge.updateMany({
      where: { id: bridge.id, revokedAt: null },
      data: { lastSeenAt: new Date() },
    });
    if (touched.count !== 1) throw new UnauthorizedException("Bridge 凭据已撤销");
    request.bridge = { id: bridge.id, ownerId: bridge.ownerId };
    return true;
  }
}
