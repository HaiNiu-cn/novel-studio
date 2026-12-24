ALTER TABLE "ModelConfig"
  ADD COLUMN "inputPricePerMillion" DECIMAL(12,6),
  ADD COLUMN "outputPricePerMillion" DECIMAL(12,6);

ALTER TABLE "AITask"
  ADD COLUMN "inputPricePerMillion" DECIMAL(12,6),
  ADD COLUMN "outputPricePerMillion" DECIMAL(12,6),
  ADD COLUMN "estimatedCostUsd" DECIMAL(14,8);

CREATE INDEX "AITask_ownerId_createdAt_status_idx" ON "AITask"("ownerId", "createdAt", "status");
