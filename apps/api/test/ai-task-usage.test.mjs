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
    findUnique: async () => ({ status: "COMPLETED", inputPricePerMillion: null, outputPricePerMillion: null }),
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
  service.prisma = { aITask: { updateMany: async (args) => { update = args; return { count: 1 }; }, findUnique: async () => ({ status: "COMPLETED", inputPricePerMillion: null, outputPricePerMillion: null }) } };
  await service.workerUpdate("task-1", "COMPLETED", { model: "m".repeat(200), usage: { prompt_tokens: -1, completion_tokens: "20", total_tokens: 2.5 }, latencyMs: -10 });
  assert.equal(update.data.providerModel.length, 120);
  assert.equal(Object.hasOwn(update.data, "promptTokens"), false);
  assert.equal(Object.hasOwn(update.data, "completionTokens"), false);
  assert.equal(Object.hasOwn(update.data, "totalTokens"), false);
  assert.equal(Object.hasOwn(update.data, "latencyMs"), false);
});

test("worker completion estimates USD cost from task price snapshots using decimal arithmetic", async () => {
  let update;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: {
    updateMany: async (args) => { update = args; return { count: 1 }; },
    findUnique: async () => ({ status: "COMPLETED", inputPricePerMillion: "2.000000", outputPricePerMillion: "8.000000" }),
  } };
  await service.workerUpdate("task-priced", "COMPLETED", {
    text: "generated",
    usage: { prompt_tokens: 250000, completion_tokens: 125000, total_tokens: 375000 },
  });
  assert.equal(update.data.estimatedCostUsd.toString(), "1.5");
});

test("worker completion omits estimated cost when token pricing is not configured", async () => {
  let update;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: {
    updateMany: async (args) => { update = args; return { count: 1 }; },
    findUnique: async () => ({ status: "COMPLETED", inputPricePerMillion: null, outputPricePerMillion: null }),
  } };
  await service.workerUpdate("task-unpriced", "COMPLETED", {
    usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 },
  });
  assert.equal(Object.hasOwn(update.data, "estimatedCostUsd"), false);
});

test("usage summary aggregates only the authenticated owner's token and estimated cost totals", async () => {
  let aggregateArgs;
  let countArgs;
  const service = Object.create(AiTasksService.prototype);
  service.prisma = { aITask: {
    aggregate: async (args) => {
      aggregateArgs = args;
      return {
        _count: { _all: 7 },
        _sum: { promptTokens: 1000, completionTokens: 2000, totalTokens: 3000, estimatedCostUsd: { toString: () => "0.01234567" } },
      };
    },
    count: async (args) => { countArgs = args; return 4; },
  } };
  const summary = await service.usageSummary("owner-1");
  assert.equal(aggregateArgs.where.ownerId, "owner-1");
  assert.equal(countArgs.where.ownerId, "owner-1");
  assert.equal(countArgs.where.estimatedCostUsd.not, null);
  assert.deepEqual(summary, {
    taskCount: 7,
    promptTokens: 1000,
    completionTokens: 2000,
    totalTokens: 3000,
    estimatedCostUsd: "0.01234567",
    pricedTaskCount: 4,
  });
});
