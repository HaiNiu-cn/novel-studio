import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ModelsService } = require("../dist/models/models.service.js");

test("model connection test pins local test endpoint and reports model count without saving credentials", async () => {
  let authorization;
  let requestPath;
  const server = createServer((request, response) => {
    authorization = request.headers.authorization;
    requestPath = request.url;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ data: [{ id: "model-a" }, { id: "model-b" }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const service = new ModelsService({}, {});
  try {
    const result = await service.testConnection({ baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "test-model", apiKey: "secret-key-123" });
    assert.equal(result.success, true);
    assert.equal(result.modelCount, 2);
    assert.equal(result.statusCode, 200);
    assert.equal(authorization, "Bearer secret-key-123");
    assert.equal(requestPath, "/v1/models");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("model connection test reports provider authentication failures without exposing secrets", async () => {
  const server = createServer((_request, response) => { response.writeHead(401); response.end("unauthorized"); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const service = new ModelsService({}, {});
  try {
    const result = await service.testConnection({ baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "test-model", apiKey: "secret-key-123" });
    assert.equal(result.success, false);
    assert.equal(result.statusCode, 401);
    assert.match(result.message, /HTTP 401/);
    assert.equal(JSON.stringify(result).includes("secret-key-123"), false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
