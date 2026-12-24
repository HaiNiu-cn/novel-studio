import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AuditLogsService } = require("../dist/audit/audit-logs.service.js");

test("audit log queries remain owner-scoped and apply bounded filters", async () => {
  let args;
  const service = new AuditLogsService({
    auditLog: { findMany: async (query) => { args = query; return []; } },
  });
  const before = new Date("2026-12-01T00:00:00.000Z");
  await service.list("owner-1", {
    limit: 25,
    before,
    action: "POST",
    resourceType: "projects",
  });
  assert.deepEqual(args.where, {
    userId: "owner-1",
    createdAt: { lt: before },
    action: { contains: "POST", mode: "insensitive" },
    resourceType: "projects",
  });
  assert.equal(args.take, 25);
  assert.deepEqual(args.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
});

test("audit log queries preserve the default latest-100 behavior", async () => {
  let args;
  const service = new AuditLogsService({
    auditLog: { findMany: async (query) => { args = query; return []; } },
  });
  await service.list("owner-2");
  assert.deepEqual(args.where, { userId: "owner-2" });
  assert.equal(args.take, 100);
});
