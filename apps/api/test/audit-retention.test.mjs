import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AuditRetentionService } = require("../dist/audit/audit-retention.service.js");

test("audit retention deletes expired rows in bounded batches", async () => {
  const previous = process.env.AUDIT_LOG_RETENTION_DAYS;
  process.env.AUDIT_LOG_RETENTION_DAYS = "30";
  const requested = [];
  let batch = 0;
  const prisma = {
    auditLog: {
      findMany: async (args) => {
        requested.push(args);
        batch += 1;
        if (batch === 1) return Array.from({ length: 1000 }, (_, index) => ({ id: `first-${index}` }));
        if (batch === 2) return [{ id: "last-row" }];
        return [];
      },
      deleteMany: async ({ where }) => ({ count: where.id.in.length }),
    },
  };
  try {
    const service = new AuditRetentionService(prisma);
    const deleted = await service.cleanupExpired();
    assert.equal(deleted, 1001);
    assert.equal(requested.length, 2);
    assert.equal(requested[0].take, 1000);
    assert.equal(requested[0].orderBy.createdAt, "asc");
    assert.equal(requested[0].where.createdAt.lt instanceof Date, true);
    assert.equal(requested[0].select.id, true);
    const ageDays = (Date.now() - requested[0].where.createdAt.lt.getTime()) / (24 * 60 * 60 * 1000);
    assert.ok(ageDays >= 29.99 && ageDays <= 30.01);
  } finally {
    if (previous === undefined) delete process.env.AUDIT_LOG_RETENTION_DAYS;
    else process.env.AUDIT_LOG_RETENTION_DAYS = previous;
  }
});

test("audit retention rejects unsafe or unbounded retention values", () => {
  const previous = process.env.AUDIT_LOG_RETENTION_DAYS;
  process.env.AUDIT_LOG_RETENTION_DAYS = "7";
  try {
    assert.throws(() => new AuditRetentionService({ auditLog: {} }), /between 30 and 3650/);
  } finally {
    if (previous === undefined) delete process.env.AUDIT_LOG_RETENTION_DAYS;
    else process.env.AUDIT_LOG_RETENTION_DAYS = previous;
  }
});
