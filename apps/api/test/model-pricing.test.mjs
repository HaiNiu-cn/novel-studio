import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ModelsService } = require("../dist/models/models.service.js");

test("model price update persists input and output rates without requiring API key changes", async () => {
  let updateArgs;
  const tx = {
    modelConfig: {
      findFirst: async () => ({ id: "model-1" }),
      update: async (args) => { updateArgs = args; return { id: "model-1", inputPricePerMillion: 0.15, outputPricePerMillion: 0.6 }; },
    },
    modelConfigUpdate: null,
  };
  const prisma = {
    modelConfig: { findFirst: async () => ({ id: "model-1" }) },
    $transaction: async (callback) => callback(tx),
  };
  const service = new ModelsService(prisma, { encrypt: () => "encrypted" });
  await service.update("owner-1", "model-1", {
    inputPricePerMillion: 0.15,
    outputPricePerMillion: 0.6,
  });
  assert.equal(updateArgs.where.id, "model-1");
  assert.equal(updateArgs.data.inputPricePerMillion, 0.15);
  assert.equal(updateArgs.data.outputPricePerMillion, 0.6);
  assert.equal(Object.hasOwn(updateArgs.data, "encryptedApiKey"), false);
});

test("model price update can clear a previously configured price", async () => {
  let updateArgs;
  const tx = {
    modelConfig: {
      findFirst: async () => ({ id: "model-1" }),
      update: async (args) => { updateArgs = args; return { id: "model-1" }; },
    },
  };
  const prisma = {
    modelConfig: { findFirst: async () => ({ id: "model-1" }) },
    $transaction: async (callback) => callback(tx),
  };
  const service = new ModelsService(prisma, { encrypt: () => "encrypted" });
  await service.update("owner-1", "model-1", {
    inputPricePerMillion: null,
    outputPricePerMillion: null,
  });
  assert.equal(updateArgs.data.inputPricePerMillion, null);
  assert.equal(updateArgs.data.outputPricePerMillion, null);
});
