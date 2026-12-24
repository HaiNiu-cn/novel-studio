const PLACEHOLDER_PATTERN = /(?:replace[-_ ]?with|change[-_ ]?this|development[-_ ]only|example[-_ ]?secret)/i;

function requireValue(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || PLACEHOLDER_PATTERN.test(value)) {
    throw new Error(`Invalid or missing production environment variable: ${name}`);
  }
  return value;
}

function validateUrl(name: string, value: string, protocols: string[]): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid production URL in environment variable: ${name}`);
  }
  if (!protocols.includes(parsed.protocol) || parsed.hash) {
    throw new Error(`Unsupported production URL in environment variable: ${name}`);
  }
}

export function validateProductionEnvironment(): void {
  if (process.env.NODE_ENV !== "production") return;

  const jwtSecret = requireValue("JWT_ACCESS_SECRET");
  const workerSecret = requireValue("AI_WORKER_SHARED_SECRET");
  if (Buffer.byteLength(jwtSecret, "utf8") < 32) {
    throw new Error("JWT_ACCESS_SECRET must contain at least 32 bytes");
  }
  if (Buffer.byteLength(workerSecret, "utf8") < 32) {
    throw new Error("AI_WORKER_SHARED_SECRET must contain at least 32 bytes");
  }

  const encodedKey = requireValue("MODEL_SECRET_ENCRYPTION_KEY");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encodedKey)) {
    throw new Error("MODEL_SECRET_ENCRYPTION_KEY must be valid base64");
  }
  const encryptionKey = Buffer.from(encodedKey, "base64");
  if (encryptionKey.length !== 32 || encryptionKey.toString("base64") !== encodedKey) {
    throw new Error("MODEL_SECRET_ENCRYPTION_KEY must decode to exactly 32 bytes");
  }

  const webOrigins = requireValue("WEB_ORIGIN").split(",").map((origin) => origin.trim());
  if (webOrigins.some((origin) => {
    try {
      const parsed = new URL(origin);
      return parsed.protocol !== "https:" || parsed.hostname.includes("*") || parsed.origin !== origin || parsed.username !== "" || parsed.password !== "";
    } catch {
      return true;
    }
  })) {
    throw new Error("WEB_ORIGIN must contain comma-separated HTTPS origins without paths or wildcards");
  }

  validateUrl("DATABASE_URL", requireValue("DATABASE_URL"), ["postgres:", "postgresql:"]);
  validateUrl("REDIS_URL", requireValue("REDIS_URL"), ["redis:", "rediss:"]);
  validateUrl("AI_WORKER_URL", requireValue("AI_WORKER_URL"), ["http:", "https:"]);

  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
  const stripeWebhook = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const creatorPrice = process.env.STRIPE_CREATOR_PRICE_ID?.trim();
  const studioPrice = process.env.STRIPE_STUDIO_PRICE_ID?.trim();
  if (stripeSecret || stripeWebhook || creatorPrice || studioPrice) {
    if (!stripeSecret || !stripeWebhook) throw new Error("STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET must be configured together");
    requireValue("STRIPE_SECRET_KEY");
    requireValue("STRIPE_WEBHOOK_SECRET");
    if (!/^sk_(?:test|live)_/.test(stripeSecret) || !/^whsec_/.test(stripeWebhook)) {
      throw new Error("Stripe secret and webhook keys have invalid formats");
    }
    const validQuota = (name: string) => {
      const value = Number(process.env[name]);
      return Number.isSafeInteger(value) && value > 0;
    }
    validateUrl("APP_PUBLIC_URL", requireValue("APP_PUBLIC_URL"), ["https:"]);
    if (creatorPrice && !/^price_/.test(requireValue("STRIPE_CREATOR_PRICE_ID"))) throw new Error("Invalid Stripe Creator price ID");
    if (studioPrice && !/^price_/.test(requireValue("STRIPE_STUDIO_PRICE_ID"))) throw new Error("Invalid Stripe Studio price ID");
    if (creatorPrice && (!validQuota("PLAN_CREATOR_MAX_ACTIVE_TASKS") || !validQuota("PLAN_CREATOR_MAX_TASKS_PER_HOUR") || !validQuota("PLAN_CREATOR_MONTHLY_TOKEN_LIMIT"))) {
      throw new Error("Creator price requires all PLAN_CREATOR_* quota settings");
    }
    if (studioPrice && (!validQuota("PLAN_STUDIO_MAX_ACTIVE_TASKS") || !validQuota("PLAN_STUDIO_MAX_TASKS_PER_HOUR") || !validQuota("PLAN_STUDIO_MONTHLY_TOKEN_LIMIT"))) {
      throw new Error("Studio price requires all PLAN_STUDIO_* quota settings");
    }
  }

  const auditRetentionDays = process.env.AUDIT_LOG_RETENTION_DAYS;
  if (auditRetentionDays !== undefined) {
    const retention = Number(auditRetentionDays);
    if (!/^\d+$/.test(auditRetentionDays) || !Number.isSafeInteger(retention) || retention < 30 || retention > 3650) {
      throw new Error("AUDIT_LOG_RETENTION_DAYS must be an integer between 30 and 3650");
    }
  }

  const securityAlertWebhook = process.env.SECURITY_ALERT_WEBHOOK_URL?.trim();
  if (securityAlertWebhook) validateUrl("SECURITY_ALERT_WEBHOOK_URL", securityAlertWebhook, ["https:"]);

  const rawPort = process.env.API_PORT?.trim() || "4000";
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535");
  }
}
