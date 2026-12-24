import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");
const { NotFoundException } = require("@nestjs/common");

test("local bridge claims only an owner's queued local-provider task", async () => {
  const calls = [];
  const task = {
    id: "task-1", ownerId: "user-1", modelConfigId: "model-1", type: "CONTINUE",
    input: { prompt: "继续", context: "故事背景" },
  };
  const service = Object.create(AiTasksService.prototype);
  service.prisma = {
    aITask: {
      findFirst: async (args) => { calls.push(args); return task; },
      updateMany: async (args) => { calls.push(args); return { count: 1 }; },
    },
  };
  service.models = { getForTask: async () => ({
    provider: "ollama", baseUrl: "http://127.0.0.1:11434", model: "qwen2.5", apiKey: "",
  }) };
  const claimed = await service.claimLocalTask("user-1");
  assert.equal(claimed.taskId, "task-1");
  assert.equal(claimed.model.provider, "ollama");
  assert.equal(claimed.prompt, "继续");
  assert.equal(calls[0].where.ownerId, "user-1");
  assert.deepEqual(calls[0].where.modelConfig.is.provider.in, ["ollama", "vllm"]);
  assert.equal(calls[1].data.status, "RUNNING");
});

test("local bridge completion remains owner- and provider-scoped", async () => {
  let completed;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { findFirst: async (args) => {
    assert.equal(args.where.ownerId, "user-1");
    assert.equal(args.where.id, "task-1");
    return { id: "task-1" };
  } } };
  service.workerUpdate = async (...args) => { completed = args; return { status: "COMPLETED" }; };
  const result = await service.completeLocalTask("user-1", "task-1", { text: "正文" });
  assert.equal(result.status, "COMPLETED");
  assert.equal(completed[0], "task-1");
  assert.equal(completed[1], "COMPLETED");
  assert.deepEqual(completed[2], { text: "正文" });
});

test("local bridge cannot complete a task outside its owner's scope", async () => {
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { findFirst: async () => null } };
  await assert.rejects(service.completeLocalTask("user-1", "foreign-task", { text: "x" }), NotFoundException);
});

test("local bridge heartbeat extends only an active task owned by the bridge account", async () => {
  let query;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { updateMany: async (args) => { query = args; return { count: 1 }; } } };
  assert.deepEqual(await service.heartbeatLocalTask("user-1", "task-1"), { success: true });
  assert.equal(query.where.ownerId, "user-1");
  assert.equal(query.where.id, "task-1");
  assert.equal(query.data.startedAt instanceof Date, true);
});
