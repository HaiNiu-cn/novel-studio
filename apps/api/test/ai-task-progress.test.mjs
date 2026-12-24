import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

function makeService({ current = { status: "RUNNING", progress: 40, phase: "正在生成内容" }, updateCount = 1 } = {}) {
  const calls = { updates: [] };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: {
    updateMany: async (args) => { calls.updates.push(args); return { count: updateCount }; },
    findUnique: async () => current,
  } };
  return { service, calls };
}

test("worker progress is scoped to running tasks and cannot move backwards", async () => {
  const { service, calls } = makeService({ current: { status: "RUNNING", progress: 40, phase: "正在生成内容" } });
  const result = await service.workerProgress("task-1", 40, "正在生成内容");
  assert.deepEqual(calls.updates[0].where, { id: "task-1", status: "RUNNING", progress: { lte: 40 } });
  assert.deepEqual(calls.updates[0].data, { progress: 40, phase: "正在生成内容" });
  assert.equal(result.updateApplied, true);
});

test("stale progress updates do not overwrite a newer phase", async () => {
  const { service, calls } = makeService({ current: { status: "RUNNING", progress: 70, phase: "正在保存结果" }, updateCount: 0 });
  const result = await service.workerProgress("task-1", 35, "正在生成内容");
  assert.deepEqual(calls.updates[0].where.progress, { lte: 35 });
  assert.equal(result.progress, 70);
  assert.equal(result.phase, "正在保存结果");
  assert.equal(result.updateApplied, false);
});

test("worker progress rejects unknown tasks", async () => {
  const { service } = makeService({ current: null, updateCount: 0 });
  await assert.rejects(() => service.workerProgress("missing", 10, "准备任务"), /AI 任务不存在/);
});
