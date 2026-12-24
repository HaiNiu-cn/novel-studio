import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { BridgeGuard } = require("../dist/bridge/bridge.guard.js");
const { UnauthorizedException } = require("@nestjs/common");

const token = "bridge-token-" + "x".repeat(40);
const tokenHash = createHash("sha256").update(token).digest("hex");

function makeContext(value) {
  const request = { headers: { "x-bridge-token": value }, bridge: undefined };
  return { request, context: { switchToHttp: () => ({ getRequest: () => request }) } };
}

test("bridge guard authenticates hashed credentials and updates last seen", async () => {
  let updated;
  const guard = new BridgeGuard({
    bridge: {
      findUnique: async (args) => {
        assert.equal(args.where.tokenHash, tokenHash);
        return { id: "bridge-1", ownerId: "user-1", revokedAt: null };
      },
      updateMany: async (args) => { updated = args; return { count: 1 }; },
    },
  });
  const ctx = makeContext(token);
  assert.equal(await guard.canActivate(ctx.context), true);
  assert.deepEqual(ctx.request.bridge, { id: "bridge-1", ownerId: "user-1" });
  assert.equal(updated.where.id, "bridge-1");
});

test("bridge guard rejects revoked or invalid credentials", async () => {
  const guard = new BridgeGuard({
    bridge: {
      findUnique: async () => ({ id: "bridge-1", ownerId: "user-1", revokedAt: new Date() }),
      updateMany: async () => ({ count: 0 }),
    },
  });
  const ctx = makeContext(token);
  await assert.rejects(guard.canActivate(ctx.context), UnauthorizedException);
});
