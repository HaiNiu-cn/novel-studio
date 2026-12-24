import { CanActivate, ExecutionContext, Injectable, OnModuleDestroy, Optional, ServiceUnavailableException, HttpException, HttpStatus } from "@nestjs/common";
import { createHmac } from "node:crypto";
import Redis from "ioredis";
import type { Request } from "express";
import { SecurityAlertService } from "../security/security-alert.service";

const INCREMENT_WITH_TTL = `
local counts = {}
for i, key in ipairs(KEYS) do
  local count = redis.call("INCR", key)
  if count == 1 then
    redis.call("EXPIRE", key, tonumber(ARGV[1]))
  end
  counts[i] = count
end
return counts
`;

@Injectable()
export class AuthRateLimitGuard implements CanActivate, OnModuleDestroy {
  constructor(@Optional() private readonly securityAlerts?: SecurityAlertService) {}

  private readonly redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  });

  async onModuleDestroy() {
    this.redis.disconnect();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const route = request.path.endsWith("/register") ? "register" : "login";
    const windowSeconds = route === "register" ? 3600 : 900;
    const ipLimit = route === "register" ? 10 : 40;
    const identityLimit = route === "register" ? 5 : 10;
    const identity = typeof request.body?.email === "string"
      ? request.body.email.trim().toLowerCase()
      : "";
    const ip = request.ip || request.socket.remoteAddress || "unknown";
    const secret = process.env.JWT_ACCESS_SECRET ?? "development-only-change-this-secret";
    const digest = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
    const keys = [
      `novel-studio:auth-rate:${route}:ip:${digest(ip)}`,
      ...(identity ? [`novel-studio:auth-rate:${route}:identity:${digest(identity)}`] : []),
    ];

    let counts: number[];
    try {
      const result = await this.redis.eval(INCREMENT_WITH_TTL, keys.length, ...keys, String(windowSeconds));
      counts = (result as number[]).map(Number);
    } catch {
      // Fail closed: authentication must not silently become unthrottled
      // when the shared rate-limit store is unavailable.
      throw new ServiceUnavailableException("认证服务暂不可用，请稍后重试");
    }

    if (counts[0] === ipLimit + 1 || (counts.length > 1 && counts[1] === identityLimit + 1)) {
      void this.securityAlerts?.emit("AUTH_RATE_LIMIT_EXCEEDED", {
        route,
        ipAddress: ip,
        identityFingerprint: identity ? digest(identity).slice(0, 16) : null,
      });
    }
    if (counts[0] > ipLimit || (counts.length > 1 && counts[1] > identityLimit)) {
      throw new HttpException("请求过于频繁，请稍后重试", HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
