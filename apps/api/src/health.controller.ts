import { Controller, Get, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import Redis from "ioredis";
import { PrismaService } from "./prisma/prisma.service";

@Controller("health")
export class HealthController implements OnModuleDestroy {
  private readonly redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 3000,
  });

  constructor(private readonly prisma: PrismaService) {}

  async onModuleDestroy() {
    this.redis.disconnect();
  }

  @Get("live")
  live() {
    return {
      status: "ok",
      service: "novel-studio-api",
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  async ready() {
    try {
      await Promise.all([
        this.prisma.$queryRaw`SELECT 1`,
        this.redis.ping(),
      ]);
    } catch {
      throw new ServiceUnavailableException("Service dependencies are unavailable");
    }

    return {
      status: "ok",
      service: "novel-studio-api",
      dependencies: { database: "ok", redis: "ok" },
      timestamp: new Date().toISOString(),
    };
  }
}
