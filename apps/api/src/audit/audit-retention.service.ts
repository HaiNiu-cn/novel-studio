import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 60 * 1000;
const BATCH_SIZE = 1000;
const MAX_BATCHES_PER_RUN = 100;

function retentionDaysFromEnvironment(): number {
  const raw = process.env.AUDIT_LOG_RETENTION_DAYS;
  if (!raw) return 365;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 30 || value > 3650) {
    throw new Error("AUDIT_LOG_RETENTION_DAYS must be an integer between 30 and 3650");
  }
  return value;
}

@Injectable()
export class AuditRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuditRetentionService.name);
  private readonly retentionDays = retentionDaysFromEnvironment();
  private startupTimer?: NodeJS.Timeout;
  private intervalTimer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.startupTimer = setTimeout(() => void this.cleanupExpired(), STARTUP_DELAY_MS);
    this.intervalTimer = setInterval(() => void this.cleanupExpired(), CLEANUP_INTERVAL_MS);
    this.startupTimer.unref?.();
    this.intervalTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
  }

  async cleanupExpired(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    const cutoff = new Date(Date.now() - this.retentionDays * DAY_MS);
    let deletedCount = 0;

    try {
      for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
        const expired = await this.prisma.auditLog.findMany({
          where: { createdAt: { lt: cutoff } },
          orderBy: { createdAt: "asc" },
          select: { id: true },
          take: BATCH_SIZE,
        });
        if (expired.length === 0) break;

        const result = await this.prisma.auditLog.deleteMany({
          where: { id: { in: expired.map((entry) => entry.id) } },
        });
        deletedCount += result.count;
        if (expired.length < BATCH_SIZE) break;
      }

      if (deletedCount > 0) {
        this.logger.log(`Deleted ${deletedCount} expired audit records (retention: ${this.retentionDays} days)`);
      }
      return deletedCount;
    } catch (error) {
      this.logger.error(
        "Audit retention cleanup failed; it will be retried on the next scheduled run",
        error instanceof Error ? error.stack : undefined,
      );
      return deletedCount;
    } finally {
      this.running = false;
    }
  }
}
