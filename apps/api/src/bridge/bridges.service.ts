import { Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class BridgesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(ownerId: string, name: string) {
    const token = randomBytes(32).toString("base64url");
    const bridge = await this.prisma.bridge.create({
      data: { ownerId, name: name.trim().slice(0, 80) || "我的本地 Bridge", tokenHash: tokenHash(token) },
      select: { id: true, name: true, lastSeenAt: true, createdAt: true },
    });
    return { ...bridge, token };
  }

  list(ownerId: string) {
    return this.prisma.bridge.findMany({
      where: { ownerId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, lastSeenAt: true, createdAt: true },
    });
  }

  async revoke(ownerId: string, id: string) {
    const result = await this.prisma.bridge.updateMany({
      where: { id, ownerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException("Bridge 不存在或已撤销");
    return { success: true };
  }
}
