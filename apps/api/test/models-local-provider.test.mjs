import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ModelsService } = require("../dist/models/models.service.js");
const { BadRequestException } = require("@nestjs/common");

test("local model providers accept loopback-only HTTP endpoints", async () => {
  const service = Object.create(ModelsService.prototype);
  assert.equal(await service.validateBaseUrl("http://127.0.0.1:11434", "ollama"), "http://127.0.0.1:11434");
  assert.equal(await service.validateBaseUrl("http://127.0.0.1:8000/v1", "vllm"), "http://127.0.0.1:8000/v1");
  await assert.rejects(service.validateBaseUrl("http://localhost:11434", "ollama"), BadRequestException);
  await assert.rejects(service.validateBaseUrl("http://192.168.1.10:11434", "ollama"), BadRequestException);
  await assert.rejects(service.validateBaseUrl("https://127.0.0.1:11434", "ollama"), BadRequestException);
  await assert.rejects(service.validateBaseUrl("http://example.com:11434", "ollama"), BadRequestException);
});

test("cloud providers still reject non-HTTPS production endpoints", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const service = Object.create(ModelsService.prototype);
  try {
    await assert.rejects(service.validateBaseUrl("http://127.0.0.1:11434", "openai-compatible"), BadRequestException);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
