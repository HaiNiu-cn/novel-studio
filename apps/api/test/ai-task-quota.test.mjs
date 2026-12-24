import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

function makeCreateService({ counts = [0, 0], projectRows = [{ id: "project-1" }], queueResult = "1-0", existingTask = null, bridgeCount = 1 } = {}) {
  const calls = { locks: [], projectChecks: [], counts: [], creates: [], queue: [], updates: [], outboxCreates: [] };
  const tx = {
    $queryRaw: async (strings, ...values) => {
      calls.locks.push({ sql: strings.join("?"), values });
      return projectRows;
    },
    project: { findFirst: async (args) => { calls.projectChecks.push(args); return { id: "project-1" }; } },
    outlineNode: { findMany: async () => [] },
    storyEntity: { findMany: async () => [] },
    timelineEvent: { findMany: async () => [] },
    storyMemory: { findMany: async () => [] },
    chapter: { findMany: async () => [] },
    bridge: { count: async () => bridgeCount },
    aITaskOutbox: { create: async (args) => { calls.outboxCreates.push(args); return args.data; } },
    aITask: {
      aggregate: async () => ({ _sum: { totalTokens: 0, reservedTokens: 0 } }),
      count: async (args) => { calls.counts.push(args); return counts.shift() ?? 0; },
      findFirst: async (args) => { calls.idempotencyLookup = args; return existingTask; },
      create: async (args) => { calls.creates.push(args); return { id: "task-1", ...args.data, retryCount: 0 }; },
      updateMany: async (args) => { calls.updates.push(args); return { count: 1 }; },
    },
  };
  const prisma = { aITask: tx.aITask, $transaction: async (callback) => callback(tx) };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = prisma;
  service.models = { getForTask: async () => ({ id: "model-1" }) };
  service.plans = { getLimits: () => ({ key: "free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 }) };
  service.redis = { eval: async (...args) => { calls.queue.push(args); return queueResult; } };
  return { service, calls };
}

const input = { type: "CONTINUE", prompt: "continue", projectId: "project-1" };

test("AI task creation enforces the per-user active task limit under an owner lock", async () => {
  const { service, calls } = makeCreateService({ counts: [3] });
  await assert.rejects(() => service.create("owner-1", input), /当前套餐同时执行的 AI 任务不能超过 3 个/);
  assert.equal(calls.locks.length, 1);
  assert.equal(calls.counts.length, 1);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.queue.length, 0);
});

test("AI task creation enforces the rolling hourly submission limit", async () => {
  const { service, calls } = makeCreateService({ counts: [0, 30] });
  await assert.rejects(() => service.create("owner-1", input), /当前套餐每小时最多提交 30 个 AI 任务/);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.queue.length, 0);
});

test("AI task creation locks owner and project, checks quotas, then enqueues", async () => {
  const { service, calls } = makeCreateService({ counts: [0, 4] });
  const result = await service.create("owner-1", input);
  assert.equal(calls.locks.length, 1);
  assert.equal(calls.projectChecks.length, 1);
  assert.equal(calls.creates.length, 1);
  assert.equal(calls.creates[0].data.status, "QUEUED");
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.outboxCreates.length, 1);
  assert.equal(calls.outboxCreates[0].data.taskId, "task-1");
  assert.equal(result.id, "task-1");
});


test("AI task creation returns the existing task for a repeated owner idempotency key", async () => {
  const existingTask = { id: "task-existing", type: "CONTINUE", status: "QUEUED", createdAt: new Date(), retryCount: 0 };
  const { service, calls } = makeCreateService({ existingTask });
  const result = await service.create("owner-1", { ...input, idempotencyKey: "same-request-key-123456" });
  assert.deepEqual(calls.idempotencyLookup.where, { ownerId: "owner-1", idempotencyKey: "same-request-key-123456" });
  assert.equal(result.id, "task-existing");
  assert.equal(result.deduplicated, true);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.counts.length, 0);
  assert.equal(calls.queue.length, 0);
});
test("new idempotent submissions persist their key and enqueue once", async () => {
  const { service, calls } = makeCreateService();
  const result = await service.create("owner-1", { ...input, idempotencyKey: "fresh-request-key-123456" });
  assert.equal(calls.creates[0].data.idempotencyKey, "fresh-request-key-123456");
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.outboxCreates.length, 1);
  assert.equal(result.deduplicated, false);
});
test("a task remains queued when Redis is unavailable because delivery is durable", async () => {
  const { service, calls } = makeCreateService({ queueResult: null });
  const result = await service.create("owner-1", input);
  assert.equal(result.status, "QUEUED");
  assert.equal(calls.outboxCreates.length, 1);
  assert.equal(calls.updates.length, 0);
  assert.equal(calls.queue.length, 0);
});

test("local Ollama tasks bypass the cloud outbox and are claimed by a bridge", async () => {
  const { service, calls } = makeCreateService();
  service.models = { getForTask: async () => ({
    id: "model-1", provider: "ollama", baseUrl: "http://127.0.0.1:11434", model: "llama3.1", apiKey: "",
  }) };
  const result = await service.create("owner-1", input);
  assert.equal(result.localExecution, true);
  assert.equal(result.status, "QUEUED");
  assert.equal(calls.outboxCreates.length, 0);
});

test("local model tasks require a recently active bridge", async () => {
  const { service, calls } = makeCreateService({ bridgeCount: 0 });
  service.models = { getForTask: async () => ({ id: "model-1", provider: "ollama" }) };
  await assert.rejects(() => service.create("owner-1", input), /请先启动已配置的 Local Bridge/);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.outboxCreates.length, 0);
});

test("monthly token quotas include estimated input and output reservations", async () => {
  const { service, calls } = makeCreateService();
  service.models = { getForTask: async () => ({ id: "model-1", provider: "openai-compatible" }) };
  service.plans = { getLimits: () => ({ key: "creator", maxActiveTasks: 6, maxTasksPerHour: 100, monthlyTokenLimit: 1000 }) };
  await assert.rejects(() => service.create("owner-1", input), /月度 Token 用量上限/);
  assert.equal(calls.creates.length, 0);
  assert.equal(calls.outboxCreates.length, 0);
});
