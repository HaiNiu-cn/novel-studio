import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

function makeDispatcher({ queueResult = "1-0", updateResults = [1, 1] } = {}) {
  const now = new Date();
  const calls = { claims: [], updates: [], queue: [] };
  const entry = { id: "outbox-1", taskId: "task-1", nextAttemptAt: now, attempts: 0 };
  const service = Object.create(AiTasksService.prototype);
  service.dispatching = false;
  service.prisma = {
    aITaskOutbox: {
      findMany: async () => [entry],
      updateMany: async (args) => {
        calls.updates.push(args);
        return { count: updateResults.shift() ?? 0 };
      },
    },
  };
  service.redis = { eval: async (...args) => { calls.queue.push(args); return queueResult; } };
  return { service, calls, entry };
}

test("outbox dispatcher claims and marks a task delivered after Redis accepts it", async () => {
  const { service, calls, entry } = makeDispatcher();
  await service.dispatchOutbox();
  assert.equal(calls.queue.length, 1);
  assert.equal(calls.updates.length, 2);
  assert.equal(calls.updates[0].where.id, entry.id);
  assert.equal(calls.updates[0].data.attempts.increment, 1);
  assert.ok(calls.updates[1].data.deliveredAt instanceof Date);
});

test("outbox dispatcher schedules a bounded retry when Redis rejects delivery", async () => {
  const { service, calls } = makeDispatcher({ queueResult: null });
  await service.dispatchOutbox();
  assert.equal(calls.queue.length, 1);
  assert.equal(calls.updates.length, 2);
  assert.ok(calls.updates[1].data.nextAttemptAt instanceof Date);
  assert.equal(calls.updates[1].data.lastError, "AI task queue is at capacity");
  assert.equal(calls.updates[1].data.deliveredAt, undefined);
});


test("outbox acknowledgement is conditional on retaining the exact delivery lease", async () => {
  const { service, calls } = makeDispatcher({ updateResults: [1, 0] });
  await service.dispatchOutbox();
  assert.equal(calls.queue.length, 1);
  assert.equal(calls.updates.length, 2);
  assert.equal(calls.updates[1].where.id, "outbox-1");
  assert.equal(calls.updates[1].where.deliveredAt, null);
  assert.deepEqual(calls.updates[1].where.nextAttemptAt, calls.updates[0].data.nextAttemptAt);
  assert.ok(calls.updates[0].data.nextAttemptAt instanceof Date);
  assert.ok(calls.updates[1].data.deliveredAt instanceof Date);
});
