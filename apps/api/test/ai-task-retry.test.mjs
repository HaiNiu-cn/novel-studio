import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

function makeService({ updateResults = [{ count: 1 }], task = { id: "task-1", status: "QUEUED", retryCount: 1 }, queueResult = "1-0", activeCount = 0 } = {}) {
  const calls = { updates: [], find: [], queue: [], upserts: [] };
  const aITask = {
    updateMany: async (args) => { calls.updates.push(args); return updateResults.shift() ?? { count: 0 }; },
    findFirst: async (args) => { calls.find.push(args); return task; },
    count: async () => activeCount,
  };
  const tx = { $queryRaw: async () => [{ id: "owner-1" }], aITask, aITaskOutbox: { upsert: async (args) => { calls.upserts.push(args); return args.create; } } };
  const prisma = { aITask, $transaction: async (callback) => callback(tx) };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = prisma;
  service.redis = { eval: async (...args) => { calls.queue.push(args); return queueResult; } };
  service.plans = { getLimits: () => ({ key: "free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 }) };
  return { service, calls };
}

test("retry atomically transitions the task and resets its durable outbox record", async () => {
  const { service, calls } = makeService();
  const result = await service.retry("owner-1", "task-1");
  assert.deepEqual(calls.updates[0].where, { id: "task-1", ownerId: "owner-1", retryCount: { lt: 3 }, OR: [{ status: "FAILED" }, { status: "CANCELLED", startedAt: null }] });
  assert.equal(calls.updates[0].data.status, "QUEUED");
  assert.equal(calls.updates[0].data.reservedTokens, 4_096);
  assert.equal(calls.updates[0].data.reservedAt instanceof Date, true);
  assert.deepEqual(calls.updates[0].data.retryCount, { increment: 1 });
  assert.equal(Object.hasOwn(calls.updates[0].data, "output"), false);
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.upserts.length, 1);
  assert.deepEqual(calls.upserts[0].where, { taskId: "task-1" });
  assert.equal(calls.upserts[0].update.deliveredAt, null);
  assert.equal(calls.upserts[0].update.attempts, 0);
  assert.deepEqual(result, { id: "task-1", status: "QUEUED", retried: true, retryCount: 2 });
});

test("retry does not enqueue a task whose state already changed", async () => {
  const { service, calls } = makeService({ updateResults: [{ count: 0 }], task: { id: "task-1", status: "RUNNING", retryCount: 0 } });
  const result = await service.retry("owner-1", "task-1");
  assert.deepEqual(result, { id: "task-1", status: "RUNNING", retried: false, retryLimitReached: false });
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.upserts.length, 0);
});

test("retry reports not found without revealing another user's task", async () => {
  const { service } = makeService({ updateResults: [{ count: 0 }], task: null });
  await assert.rejects(() => service.retry("other-user", "task-1"), /AI 任务不存在/);
});

test("retry remains queued and records durable delivery when Redis is unavailable", async () => {
  const { service, calls } = makeService({ queueResult: null, updateResults: [{ count: 1 }] });
  const result = await service.retry("owner-1", "task-1");
  assert.deepEqual(result, { id: "task-1", status: "QUEUED", retried: true, retryCount: 2 });
  assert.equal(calls.updates.length, 1);
  assert.equal(calls.upserts.length, 1);
  assert.equal(calls.queue.length, 0);
});

test("does not restart a cancelled task after the worker has started generation", async () => {
  const { service, calls } = makeService({
    updateResults: [{ count: 0 }],
    task: { id: "task-1", status: "CANCELLED", startedAt: new Date(), retryCount: 0 },
  });
  const result = await service.retry("owner-1", "task-1");
  assert.deepEqual(calls.updates[0].where, {
    id: "task-1", ownerId: "owner-1", retryCount: { lt: 3 },
    OR: [{ status: "FAILED" }, { status: "CANCELLED", startedAt: null }],
  });
  assert.deepEqual(result, { id: "task-1", status: "CANCELLED", retried: false, retryLimitReached: false });
  assert.equal(calls.queue.length, 0);
});

test("retry is capped after three attempts for one task", async () => {
  const { service, calls } = makeService({
    updateResults: [{ count: 0 }],
    task: { id: "task-1", status: "FAILED", retryCount: 3 },
  });
  const result = await service.retry("owner-1", "task-1");
  assert.deepEqual(result, { id: "task-1", status: "FAILED", retried: false, retryLimitReached: true });
  assert.equal(calls.queue.length, 0);
});

test("retry respects the per-user active task limit", async () => {
  const { service, calls } = makeService({ activeCount: 3 });
  await assert.rejects(() => service.retry("owner-1", "task-1"), /当前套餐同时执行的 AI 任务不能超过 3 个/);
  assert.equal(calls.updates.length, 0);
  assert.equal(calls.queue.length, 0);
});

test("task detail retrieval is scoped to the authenticated owner and returns prompt context", async () => {
  let query;
  const expected = {
    id: "task-1",
    type: "CONTINUE",
    status: "COMPLETED",
    input: { prompt: "继续写下一章", context: "上一章内容" },
    output: { text: "新章节正文" },
    error: null,
    retryCount: 0,
    createdAt: new Date(),
    startedAt: new Date(),
    completedAt: new Date(),
  };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { findFirst: async (args) => { query = args; return expected; } } };
  const result = await service.get("owner-1", "task-1");
  assert.deepEqual(query.where, { id: "task-1", ownerId: "owner-1" });
  assert.deepEqual(result.input, expected.input);
  assert.deepEqual(result.output, expected.output);
});

test("task detail retrieval does not disclose another user's task", async () => {
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { findFirst: async () => null } };
  await assert.rejects(() => service.get("other-user", "task-1"), /AI 任务不存在/);
});
