import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

export type AuditLogQuery = {
  limit?: number;
  before?: Date;
  action?: string;
  resourceType?: string;
};

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  list(ownerId: string, query: AuditLogQuery = {}) {
    const where = {
      userId: ownerId,
      ...(query.before ? { createdAt: { lt: query.before } } : {}),
      ...(query.action ? { action: { contains: query.action, mode: "insensitive" as const } } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
    };
    return this.prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit ?? 100,
      select: {
        id: true, action: true, resourceType: true, resourceId: true,
        statusCode: true, ipAddress: true, userAgent: true, metadata: true, createdAt: true,
      },
    });
  }
}
