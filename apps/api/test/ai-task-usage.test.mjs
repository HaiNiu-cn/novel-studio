import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { AiTasksService } = require("../dist/ai-tasks/ai-tasks.service.js");

test("worker completion persists safe provider model, token usage, and latency telemetry", async () => {
  let update;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: {
    updateMany: async (args) => { update = args; return { count: 1 }; },
    findUnique: async () => ({ status: "COMPLETED" }),
  } };
  const output = { text: "generated", model: "provider-model-v2", usage: { prompt_tokens: 123, completion_tokens: 456, total_tokens: 579 }, latencyMs: 2345 };
  const result = await service.workerUpdate("task-1", "COMPLETED", output);
  assert.equal(update.data.providerModel, "provider-model-v2");
  assert.equal(update.data.promptTokens, 123);
  assert.equal(update.data.completionTokens, 456);
  assert.equal(update.data.totalTokens, 579);
  assert.equal(update.data.latencyMs, 2345);
  assert.equal(update.data.progress, 100);
  assert.equal(result.transitionApplied, true);
});

test("worker usage telemetry ignores malformed provider values", async () => {
  let update;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: { updateMany: async (args) => { update = args; return { count: 1 }; }, findUnique: async () => ({ status: "COMPLETED" }) } };
  await service.workerUpdate("task-1", "COMPLETED", { model: "m".repeat(200), usage: { prompt_tokens: -1, completion_tokens: "20", total_tokens: 2.5 }, latencyMs: -10 });
  assert.equal(update.data.providerModel.length, 120);
  assert.equal(Object.hasOwn(update.data, "promptTokens"), false);
  assert.equal(Object.hasOwn(update.data, "completionTokens"), false);
  assert.equal(Object.hasOwn(update.data, "totalTokens"), false);
  assert.equal(Object.hasOwn(update.data, "latencyMs"), false);
});
