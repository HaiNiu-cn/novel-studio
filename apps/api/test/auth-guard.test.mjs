import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AuthGuard } = require("../dist/auth/auth.guard.js");
const { UnauthorizedException } = require("@nestjs/common");

function createGuard(payload, tokenVersion) {
  const request = {
    headers: { authorization: "Bearer test-token" },
    user: undefined,
  };
  let lookups = 0;
  const guard = new AuthGuard(
    { verifyAsync: async () => payload },
    {
      user: {
        findUnique: async ({ where, select }) => {
          lookups += 1;
          assert.deepEqual(where, { id: payload.sub });
          assert.deepEqual(select, { tokenVersion: true });
          return tokenVersion === null ? null : { tokenVersion };
        },
      },
    },
  );
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  return { guard, context, request, getLookups: () => lookups };
}

test("accepts a current access token and attaches only the authenticated identity", async () => {
  const { guard, context, request, getLookups } = createGuard(
    { sub: "user-1", email: "writer@example.com", ver: 4, extra: "ignored" },
    4,
  );

  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(request.user, { sub: "user-1", email: "writer@example.com" });
  assert.equal(getLookups(), 1);
});

test("rejects a token after the account token version has been incremented on logout", async () => {
  const { guard, context, request } = createGuard(
    { sub: "user-1", email: "writer@example.com", ver: 4 },
    5,
  );

  await assert.rejects(guard.canActivate(context), UnauthorizedException);
  assert.equal(request.user, undefined);
});

test("accepts a legacy token only while the account remains at version zero", async () => {
  const legacy = { sub: "user-1", email: "writer@example.com" };
  const beforeLogout = createGuard(legacy, 0);
  assert.equal(await beforeLogout.guard.canActivate(beforeLogout.context), true);

  const afterLogout = createGuard(legacy, 1);
  await assert.rejects(afterLogout.guard.canActivate(afterLogout.context), UnauthorizedException);
});

test("rejects a token when its account no longer exists", async () => {
  const { guard, context } = createGuard(
    { sub: "deleted-user", email: "writer@example.com", ver: 0 },
    null,
  );

  await assert.rejects(guard.canActivate(context), UnauthorizedException);
});

test("rejects malformed token versions before querying the database", async () => {
  for (const ver of [-1, 1.5, "1", null]) {
    const { guard, context, getLookups } = createGuard(
      { sub: "user-1", email: "writer@example.com", ver },
      0,
    );
    await assert.rejects(guard.canActivate(context), UnauthorizedException);
    assert.equal(getLookups(), 0);
  }
});

test("rejects incomplete identity claims before querying the database", async () => {
  for (const payload of [
    { email: "writer@example.com", ver: 0 },
    { sub: "user-1", ver: 0 },
    null,
  ]) {
    const { guard, context, getLookups } = createGuard(payload, 0);
    await assert.rejects(guard.canActivate(context), UnauthorizedException);
    assert.equal(getLookups(), 0);
  }
});

test("maps JWT verification failures to an authentication error", async () => {
  const request = { headers: { authorization: "Bearer expired-token" }, user: undefined };
  const guard = new AuthGuard(
    { verifyAsync: async () => { throw new Error("expired"); } },
    { user: { findUnique: async () => { throw new Error("must not query"); } } },
  );
  const context = { switchToHttp: () => ({ getRequest: () => request }) };

  await assert.rejects(guard.canActivate(context), UnauthorizedException);
  assert.equal(request.user, undefined);
});
