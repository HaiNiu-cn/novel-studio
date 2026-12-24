import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AuthService } = require("../dist/auth/auth.service.js");
const { BadRequestException } = require("@nestjs/common");

const rawToken = "p".repeat(48);
const tokenHash = createHash("sha256").update(rawToken).digest("hex");

test("password reset consumes a one-time token and revokes all sessions", async () => {
  const calls = [];
  const reset = { id: "reset-1", userId: "user-1", tokenHash, expiresAt: new Date(Date.now() + 60_000), usedAt: null };
  const tx = {
    passwordResetToken: {
      updateMany: async (args) => { calls.push({ model: "reset", args }); return { count: 1 }; },
    },
    user: { update: async (args) => { calls.push({ model: "user", args }); return {}; } },
    session: { updateMany: async (args) => { calls.push({ model: "session", args }); return { count: 2 }; } },
  };
  const prisma = {
    passwordResetToken: { findUnique: async () => reset },
    $transaction: async (callback) => callback(tx),
  };
  const service = new AuthService(prisma, { signAsync: async () => "access" });
  const result = await service.resetPassword(rawToken, "new-long-password");
  assert.equal(result.success, true);
  assert.equal(calls.find((call) => call.model === "user").args.data.tokenVersion.increment, 1);
  assert.deepEqual(calls.find((call) => call.model === "session").args.where, { userId: "user-1", revokedAt: null });
});

test("password reset rejects expired or already used tokens", async () => {
  const service = new AuthService({
    passwordResetToken: { findUnique: async () => ({ id: "reset-1", userId: "user-1", expiresAt: new Date(Date.now() - 1000), usedAt: null }) },
  }, { signAsync: async () => "access" });
  await assert.rejects(service.resetPassword(rawToken, "new-long-password"), BadRequestException);
});
