import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { BridgesService } = require("../dist/bridge/bridges.service.js");
const { BadRequestException } = require("@nestjs/common");

test("bridge creation returns a one-time token while storing only its hash", async () => {
  let stored;
  const service = new BridgesService({
    bridge: {
      count: async () => 0,
      create: async (args) => { stored = args.data; return { id: "bridge-1", name: args.data.name, lastSeenAt: null, createdAt: new Date() }; },
    },
  });
  const result = await service.create("user-1", "Desktop");
  assert.equal(result.id, "bridge-1");
  assert.equal(result.token.length > 32, true);
  assert.equal(stored.ownerId, "user-1");
  assert.equal(stored.tokenHash, createHash("sha256").update(result.token).digest("hex"));
  assert.notEqual(stored.tokenHash, result.token);
});

test("bridge creation enforces the per-account active bridge limit", async () => {
  const service = new BridgesService({ bridge: { count: async () => 5, create: async () => { throw new Error("should not create"); } } });
  await assert.rejects(service.create("user-1", "Sixth"), BadRequestException);
});
