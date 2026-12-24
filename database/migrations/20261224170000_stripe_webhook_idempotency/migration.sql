ALTER TABLE "Subscription"
ADD COLUMN "providerUpdatedAt" TIMESTAMP(3);

CREATE TABLE "StripeWebhookEvent" (
    "id" TEXT NOT NULL,
    "eventId" VARCHAR(255) NOT NULL,
    "eventType" VARCHAR(160) NOT NULL,
    "stripeCreatedAt" TIMESTAMP(3),
    "processingAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StripeWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StripeWebhookEvent_eventId_key"
ON "StripeWebhookEvent"("eventId");

CREATE INDEX "StripeWebhookEvent_processedAt_createdAt_idx"
ON "StripeWebhookEvent"("processedAt", "createdAt");
