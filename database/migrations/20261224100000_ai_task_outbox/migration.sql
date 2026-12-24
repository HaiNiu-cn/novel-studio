CREATE TABLE "AITaskOutbox" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deliveredAt" TIMESTAMP(3),
  "lastError" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AITaskOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AITaskOutbox_taskId_key" ON "AITaskOutbox"("taskId");
CREATE INDEX "AITaskOutbox_deliveredAt_nextAttemptAt_createdAt_idx" ON "AITaskOutbox"("deliveredAt", "nextAttemptAt", "createdAt");

ALTER TABLE "AITaskOutbox" ADD CONSTRAINT "AITaskOutbox_taskId_fkey"
  FOREIGN KEY ("taskId") REFERENCES "AITask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
