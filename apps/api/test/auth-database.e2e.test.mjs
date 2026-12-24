import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

process.env.JWT_ACCESS_SECRET ||= randomBytes(48).toString("base64url");

const require = createRequire(import.meta.url);
const { Test } = require("@nestjs/testing");
const { ValidationPipe } = require("@nestjs/common");
const { JwtModule } = require("@nestjs/jwt");
const { AuthController } = require("../dist/auth/auth.controller.js");
const { AuthService } = require("../dist/auth/auth.service.js");
const { AuthGuard } = require("../dist/auth/auth.guard.js");
const { AuthRateLimitGuard } = require("../dist/auth/auth-rate-limit.guard.js");
const { PrismaModule } = require("../dist/prisma/prisma.module.js");
const { PrismaService } = require("../dist/prisma/prisma.service.js");

test("real HTTP auth flow persists accounts and rotates/revokes database sessions", { timeout: 45_000, skip: !process.env.DATABASE_URL }, async () => {
  const email = `e2e-${randomBytes(12).toString("hex")}@example.test`;
  const password = "e2e-long-password-123";
  let moduleRef;
  let app;
  let prisma;

  try {
    moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, JwtModule.register({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: "15m" } })],
      controllers: [AuthController],
      providers: [AuthService, AuthGuard, { provide: AuthRateLimitGuard, useValue: { canActivate: () => true } }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.listen(0, "127.0.0.1");
    prisma = app.get(PrismaService);
    const address = app.getHttpServer().address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const request = (path, init = {}) => fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { connection: "close", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(8_000),
    });

    const registration = await request("/api/auth/register", {
      method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "novel-studio-db-e2e" },
      body: JSON.stringify({ email, password, displayName: "E2E Writer" }),
    });
    assert.equal(registration.status, 201);
    console.log("[auth-db-e2e] registration passed");
    const registered = await registration.json();
    assert.equal(typeof registered.accessToken, "string");
    assert.equal(typeof registered.refreshToken, "string");

    const login = await request("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(login.status, 201);
    console.log("[auth-db-e2e] login passed");
    const loggedIn = await login.json();
    assert.equal(typeof loggedIn.refreshToken, "string");

    const firstRefresh = await request("/api/auth/refresh", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: registered.refreshToken }),
    });
    assert.equal(firstRefresh.status, 201);
    console.log("[auth-db-e2e] refresh rotation passed");
    const rotated = await firstRefresh.json();
    assert.notEqual(rotated.refreshToken, registered.refreshToken);

    const replay = await request("/api/auth/refresh", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: registered.refreshToken }),
    });
    assert.equal(replay.status, 409);
    console.log("[auth-db-e2e] refresh replay rejected");

    const sessions = await request("/api/auth/sessions", {
      headers: { Authorization: `Bearer ${rotated.accessToken}` },
    });
    assert.equal(sessions.status, 200);
    assert.equal((await sessions.json()).length, 2);
    console.log("[auth-db-e2e] session listing passed");

    const logout = await request("/api/auth/logout", {
      method: "POST", headers: { Authorization: `Bearer ${rotated.accessToken}` },
    });
    assert.equal(logout.status, 201);
    assert.equal((await logout.json()).success, true);
    console.log("[auth-db-e2e] logout passed");

    const revoked = await request("/api/auth/sessions", {
      headers: { Authorization: `Bearer ${rotated.accessToken}` },
    });
    assert.equal(revoked.status, 401);
    console.log("[auth-db-e2e] revoked session rejected");
  } finally {
    if (prisma) {
      await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
    }
    if (app) {
      app.getHttpServer().closeAllConnections?.();
      app.getHttpServer().closeIdleConnections?.();
      await app.close().catch(() => undefined);
    } else if (moduleRef) {
      await moduleRef.close().catch(() => undefined);
    }
  }
});
