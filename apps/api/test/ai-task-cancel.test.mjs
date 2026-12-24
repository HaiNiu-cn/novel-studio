import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

function makeService({ updateCount = 1, task = { id: "task-1", status: "CANCELLED" } } = {}) {
  const calls = { locks: 0, updates: [], finds: [], transactions: 0 };
  const tx = {
    $queryRaw: async () => { calls.locks += 1; return [{ id: "owner-1" }]; },
    aITask: {
      updateMany: async (args) => { calls.updates.push(args); return { count: updateCount }; },
      findFirst: async (args) => { calls.finds.push(args); return task; },
    },
  };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = {
    $transaction: async (callback) => {
      calls.transactions += 1;
      return callback(tx);
    },
  };
  return { service, calls };
}

test("cancellation is serialized with other owner-scoped task mutations", async () => {
  const { service, calls } = makeService();
  const result = await service.cancel("owner-1", "task-1");

  assert.equal(calls.transactions, 1);
  assert.equal(calls.locks, 1);
  assert.deepEqual(calls.updates[0].where.id, "task-1");
  assert.equal(calls.updates[0].where.ownerId, "owner-1");
  assert.deepEqual(calls.updates[0].where.status, { in: ["QUEUED", "RUNNING"] });
  assert.equal(Object.hasOwn(calls.updates[0].where, "output"), true);
  assert.equal(calls.updates[0].data.status, "CANCELLED");
  assert.equal(calls.updates[0].data.phase, "已取消");
  assert.equal(calls.updates[0].data.error, "用户已取消任务");
  assert.ok(calls.updates[0].data.completedAt instanceof Date);
  assert.deepEqual(calls.finds[0].where, { id: "task-1", ownerId: "owner-1" });
  assert.deepEqual(result, { id: "task-1", status: "CANCELLED", cancelled: true });
});

test("cancellation reports when a task has already reached a terminal state", async () => {
  const { service, calls } = makeService({
    updateCount: 0,
    task: { id: "task-1", status: "COMPLETED" },
  });
  const result = await service.cancel("owner-1", "task-1");

  assert.equal(calls.locks, 1);
  assert.deepEqual(result, { id: "task-1", status: "COMPLETED", cancelled: false });
});

test("cancellation does not reveal another owner's task", async () => {
  const { service, calls } = makeService({ updateCount: 0, task: null });
  await assert.rejects(() => service.cancel("other-owner", "task-1"), /AI 任务不存在/);
  assert.equal(calls.locks, 1);
});
