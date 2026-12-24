import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
console.log("[auth-routes-e2e] loading test dependencies");
const { Test } = require("@nestjs/testing");
const { ValidationPipe } = require("@nestjs/common");
const { AuthController } = require("../dist/auth/auth.controller.js");
const { AuthService } = require("../dist/auth/auth.service.js");
const { AuthGuard } = require("../dist/auth/auth.guard.js");
const { AuthRateLimitGuard } = require("../dist/auth/auth-rate-limit.guard.js");
console.log("[auth-routes-e2e] test dependencies loaded");

test("HTTP auth routes validate payloads and pass request metadata through guards", { timeout: 30_000 }, async () => {
  const calls = [];
  const auth = {
    login: async (body, metadata) => { calls.push({ action: "login", body, metadata }); return { accessToken: "access", refreshToken: "refresh" }; },
    refresh: async (token, metadata) => { calls.push({ action: "refresh", token, metadata }); return { accessToken: "next-access", refreshToken: "next-refresh" }; },
    listSessions: async (ownerId) => { calls.push({ action: "sessions", ownerId }); return [{ id: "session-1" }]; },
    logout: async (ownerId) => { calls.push({ action: "logout", ownerId }); return { success: true }; },
    requestPasswordReset: async (email) => { calls.push({ action: "reset-request", email }); return { success: true }; },
    resetPassword: async (token, password) => { calls.push({ action: "reset-confirm", token, password }); return { success: true }; },
  };

  console.log("[auth-routes-e2e] compiling test module");
  const builder = Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      { provide: AuthService, useValue: auth },
      {
        provide: AuthGuard,
        useValue: { canActivate: (context) => {
          context.switchToHttp().getRequest().user = { sub: "user-1", email: "writer@example.com" };
          return true;
        } },
      },
      { provide: AuthRateLimitGuard, useValue: { canActivate: () => true } },
    ],
  });\n  builder.overrideGuard(AuthGuard).useValue({ canActivate: (context) => {\n    context.switchToHttp().getRequest().user = { sub: "user-1", email: "writer@example.com" };\n    return true;\n  } });\n  builder.overrideGuard(AuthRateLimitGuard).useValue({ canActivate: () => true });\n  const moduleRef = await builder.compile();

  console.log("[auth-routes-e2e] test module compiled");
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, "127.0.0.1");
  console.log("[auth-routes-e2e] server listening");
  const address = app.getHttpServer().address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const request = (path, init = {}) => fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { connection: "close", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(5_000),
  });

  try {
    const invalid = await request("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email", password: "password123" }),
    });
    assert.equal(invalid.status, 400);
    await invalid.arrayBuffer();
    console.log("[auth-routes-e2e] invalid payload rejected");

    const login = await request("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "e2e-test-agent" },
      body: JSON.stringify({ email: "writer@example.com", password: "password123" }),
    });
    assert.equal(login.status, 201);
    assert.equal((await login.json()).accessToken, "access");
    assert.equal(calls.find((call) => call.action === "login").metadata.userAgent, "e2e-test-agent");
    console.log("[auth-routes-e2e] login route passed");

    const refresh = await request("/api/auth/refresh", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: "r".repeat(48) }),
    });
    assert.equal(refresh.status, 201);
    assert.equal((await refresh.json()).refreshToken, "next-refresh");
    console.log("[auth-routes-e2e] refresh route passed");

    const sessions = await request("/api/auth/sessions");
    assert.equal(sessions.status, 200);
    assert.deepEqual(await sessions.json(), [{ id: "session-1" }]);
    assert.equal(calls.find((call) => call.action === "sessions").ownerId, "user-1");
    console.log("[auth-routes-e2e] session route passed");

    const logout = await request("/api/auth/logout", { method: "POST" });
    assert.equal(logout.status, 201);
    assert.equal((await logout.json()).success, true);
    assert.equal(calls.find((call) => call.action === "logout").ownerId, "user-1");
    console.log("[auth-routes-e2e] logout route passed");

    const resetRequest = await request("/api/auth/password-reset/request", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "writer@example.com" }),
    });
    assert.equal(resetRequest.status, 201);
    await resetRequest.arrayBuffer();
    console.log("[auth-routes-e2e] reset request route passed");
    assert.equal(calls.find((call) => call.action === "reset-request").email, "writer@example.com");

    const resetConfirm = await request("/api/auth/password-reset/confirm", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "t".repeat(48), password: "new-password-123" }),
    });
    assert.equal(resetConfirm.status, 201);
    await resetConfirm.arrayBuffer();
    console.log("[auth-routes-e2e] reset confirm route passed");
    assert.equal(calls.find((call) => call.action === "reset-confirm").password, "new-password-123");
  } finally {
    app.getHttpServer().closeAllConnections?.();
    app.getHttpServer().closeIdleConnections?.();
    await app.close();
    console.log("[auth-routes-e2e] server closed");
  }
});
