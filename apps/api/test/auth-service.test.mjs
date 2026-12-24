import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AuthService } = require("../dist/auth/auth.service.js");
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

test("login performs password verification, returns a generic error, and records a safe failure event", async () => {
  let lookups = 0;
  let alert;
  const service = new AuthService(
    { user: { findUnique: async () => { lookups += 1; return null; } } },
    { signAsync: async () => "token" },
    { emit: async (...args) => { alert = args; } },
  );

  await assert.rejects(
    service.login({ email: "unknown@example.com", password: "valid-length-password" }),
    (error) => error instanceof UnauthorizedException && error.message === "邮箱或密码错误",
  );
  assert.equal(lookups, 1);
  assert.equal(alert[0], "AUTH_LOGIN_FAILED");
  assert.equal(alert[1].ipAddress, null);
  assert.match(alert[1].emailFingerprint, /^[a-f0-9]{16}$/);
  assert.equal(alert[2], false);
});
