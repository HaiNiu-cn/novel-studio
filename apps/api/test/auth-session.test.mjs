import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AuthService } = require("../dist/auth/auth.service.js");
const { AuthGuard } = require("../dist/auth/auth.guard.js");
const { Prisma } = require("@prisma/client");
const { BadRequestException, ConflictException, UnauthorizedException } = require("@nestjs/common");

test("registration rejects passwords longer than bcrypt's 72-byte limit", async () => {
  const service = new AuthService(
    { user: { findUnique: async () => null, create: async () => { throw new Error("must not create"); } } },
    { signAsync: async () => "token" },
  );
  await assert.rejects(
    service.register({ email: "writer@example.com", password: "密".repeat(25) }),
    BadRequestException,
  );
});

test("login rejects passwords longer than bcrypt's 72-byte limit without querying the user", async () => {
  const service = new AuthService(
    { user: { findUnique: async () => { throw new Error("must not query"); } } },
    { signAsync: async () => "token" },
  );
  await assert.rejects(
    service.login({ email: "writer@example.com", password: "密".repeat(25) }),
    UnauthorizedException,
  );
});

test("registration maps a concurrent unique-email violation to conflict", async () => {
  const uniqueError = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
  });
  const service = new AuthService(
    {
      user: {
        findUnique: async () => null,
        create: async () => { throw uniqueError; },
      },
    },
    { signAsync: async () => "token" },
  );
  await assert.rejects(
    service.register({ email: "WRITER@example.com", password: "long-enough-password" }),
    ConflictException,
  );
});

test("logout revokes every active refresh session and increments token version", async () => {
  const calls = [];
  const service = new AuthService(
    {
      session: { updateMany: async (args) => { calls.push({ model: "session", args }); return { count: 2 }; } },
      user: { updateMany: async (args) => { calls.push({ model: "user", args }); return { count: 1 }; } },
      $transaction: async (operations) => Promise.all(operations),
    },
    { signAsync: async () => "token" },
  );
  assert.deepEqual(await service.logout("user-1"), { success: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args.where, { userId: "user-1", revokedAt: null });
  assert.deepEqual(calls[1].args, { where: { id: "user-1" }, data: { tokenVersion: { increment: 1 } } });
});

function guardContext() {
  const request = { headers: { authorization: "Bearer access-token" } };
  return {
    request,
    context: { switchToHttp: () => ({ getRequest: () => request }) },
  };
}

test("auth guard accepts a version-zero legacy token", async () => {
  const { request, context } = guardContext();
  const guard = new AuthGuard(
    { verifyAsync: async () => ({ sub: "user-1", email: "writer@example.com" }) },
    { user: { findUnique: async () => ({ tokenVersion: 0 }) } },
  );
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(request.user, { sub: "user-1", email: "writer@example.com" });
});

test("auth guard rejects a token after its account token version changes", async () => {
  const { context } = guardContext();
  const guard = new AuthGuard(
    { verifyAsync: async () => ({ sub: "user-1", email: "writer@example.com", ver: 0 }) },
    { user: { findUnique: async () => ({ tokenVersion: 1 }) } },
  );
  await assert.rejects(guard.canActivate(context), UnauthorizedException);
});

test("auth guard rejects a revoked session even when token version matches", async () => {
  const { context } = guardContext();
  const guard = new AuthGuard(
    { verifyAsync: async () => ({ sub: "user-1", email: "writer@example.com", ver: 0, sid: "session-1" }) },
    {
      user: { findUnique: async () => ({ tokenVersion: 0 }) },
      session: { findFirst: async () => null },
    },
  );
  await assert.rejects(guard.canActivate(context), UnauthorizedException);
});
