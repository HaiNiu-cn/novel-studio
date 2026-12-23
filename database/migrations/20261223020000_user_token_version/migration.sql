-- Revoke all previously issued access tokens when a user's token version changes.
ALTER TABLE "User"
ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
