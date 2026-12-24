import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  list(ownerId: string) {
    return this.prisma.auditLog.findMany({
      where: { userId: ownerId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, action: true, resourceType: true, resourceId: true,
        statusCode: true, ipAddress: true, userAgent: true, metadata: true, createdAt: true,
      },
    });
  }
}
