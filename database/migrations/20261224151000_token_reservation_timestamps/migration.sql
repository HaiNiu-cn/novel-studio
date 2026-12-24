ALTER TABLE "AITask" ADD COLUMN "reservedAt" TIMESTAMP(3);
CREATE INDEX "AITask_ownerId_reservedAt_idx" ON "AITask"("ownerId", "reservedAt");
