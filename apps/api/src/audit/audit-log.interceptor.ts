import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, finalize } from "rxjs";
import { PrismaService } from "../prisma/prisma.service";

type AuditRequest = Request & { user?: { sub?: string } };

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuditRequest>();
    const response = http.getResponse<Response>();
    const method = request.method.toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return next.handle();

    const startedAt = Date.now();
    return next.handle().pipe(finalize(() => {
      const userId = request.user?.sub;
      if (!userId) return;
      const routePath = typeof request.route?.path === "string" ? request.route.path : request.path;
      const segments = routePath.split("/").filter(Boolean);
      const resourceType = segments[0]?.replace(/[^a-z0-9_-]/gi, "").slice(0, 80) || null;
      const params = request.params as Record<string, unknown>;
      const resourceId = Object.entries(params).find(([key, value]) =>
        /(?:^id$|Id$)/.test(key) && typeof value === "string",
      )?.[1] as string | undefined;
      const agent = request.headers["user-agent"];
      void this.prisma.auditLog.create({
        data: {
          userId,
          action: `${method} ${routePath}`.slice(0, 160),
          resourceType,
          resourceId: resourceId?.slice(0, 160) ?? null,
          statusCode: response.statusCode || 200,
          ipAddress: request.ip?.slice(0, 64) ?? null,
          userAgent: (Array.isArray(agent) ? agent[0] : agent)?.slice(0, 500) ?? null,
          metadata: { durationMs: Math.max(0, Date.now() - startedAt) },
        },
      }).catch(() => {
        // Auditing must never turn a successful business operation into a failed response.
      });
    }));
  }
}
