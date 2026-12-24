ALTER TABLE "AITask" ADD COLUMN "idempotencyKey" VARCHAR(128);

CREATE UNIQUE INDEX "AITask_ownerId_idempotencyKey_key" ON "AITask"("ownerId", "idempotencyKey");
