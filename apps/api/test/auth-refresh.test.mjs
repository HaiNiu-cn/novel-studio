import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AuthService } = require("../dist/auth/auth.service.js");
const { ConflictException, UnauthorizedException } = require("@nestjs/common");

const refreshToken = "r".repeat(48);
const tokenHash = createHash("sha256").update(refreshToken).digest("hex");
const user = { id: "user-1", email: "writer@example.com", displayName: "Writer", tokenVersion: 2, createdAt: new Date() };

test("refresh rotates a hashed token and binds access token to the new session", async () => {
  let created;
  let signed;
  const oldSession = {
    id: "old-session", userId: "user-1", refreshTokenHash: tokenHash, familyId: "family-1",
    revokedAt: null, expiresAt: new Date(Date.now() + 60_000), userAgent: "old", ipAddress: "127.0.0.1", user,
  };
  const tx = {
    session: {
      updateMany: async () => ({ count: 1 }),
      create: async ({ data }) => { created = data; return { id: "new-session" }; },
    },
  };
  const prisma = {
    session: { findUnique: async () => oldSession },
    $transaction: async (callback) => callback(tx),
  };
  const service = new AuthService(prisma, { signAsync: async (payload) => { signed = payload; return "access"; } });
  const result = await service.refresh(refreshToken, { userAgent: "new agent" });
  assert.equal(result.accessToken, "access");
  assert.equal(result.refreshToken.length > 40, true);
  assert.equal(created.userId, "user-1");
  assert.equal(created.familyId, "family-1");
  assert.equal(created.userAgent, "new agent");
  assert.notEqual(created.refreshTokenHash, tokenHash);
  assert.equal(signed.sid, "new-session");
  assert.equal(signed.ver, 2);
});

test("replay of a recently rotated token does not revoke a concurrent winner", async () => {
  const service = new AuthService(
    {
      session: { findUnique: async () => ({
        id: "old-session", userId: "user-1", familyId: "family-1",
        revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000), user,
      }) },
    },
    { signAsync: async () => "access" },
  );
  await assert.rejects(service.refresh(refreshToken), ConflictException);
});

test("unknown refresh tokens are rejected", async () => {
  const service = new AuthService({ session: { findUnique: async () => null } }, { signAsync: async () => "access" });
  await assert.rejects(service.refresh(refreshToken), UnauthorizedException);
});
