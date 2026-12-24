CREATE TABLE "Bridge" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Bridge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Bridge_tokenHash_key" ON "Bridge"("tokenHash");
CREATE INDEX "Bridge_ownerId_revokedAt_createdAt_idx" ON "Bridge"("ownerId", "revokedAt", "createdAt");
ALTER TABLE "Bridge" ADD CONSTRAINT "Bridge_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
