import { Injectable, Logger } from "@nestjs/common";

export type SecurityAlertDetails = Record<string, string | number | boolean | null | undefined>;

@Injectable()
export class SecurityAlertService {
  private readonly logger = new Logger(SecurityAlertService.name);

  async emit(event: string, details: SecurityAlertDetails = {}, notify = true): Promise<void> {
    const payload = {
      event,
      occurredAt: new Date().toISOString(),
      details,
    };
    this.logger.warn(JSON.stringify(payload));

    const webhookUrl = process.env.SECURITY_ALERT_WEBHOOK_URL?.trim();
    if (!notify || !webhookUrl) return;

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        this.logger.error(`Security alert webhook returned HTTP ${response.status}`);
      }
    } catch {
      this.logger.error("Security alert webhook delivery failed");
    }
  }
}
