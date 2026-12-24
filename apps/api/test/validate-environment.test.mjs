import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { validateProductionEnvironment } = require("../dist/config/validate-environment.js");

const ENV_KEYS = [
  "NODE_ENV",
  "JWT_ACCESS_SECRET",
  "AI_WORKER_SHARED_SECRET",
  "AI_WORKER_URL",
  "MODEL_SECRET_ENCRYPTION_KEY",
  "WEB_ORIGIN",
  "DATABASE_URL",
  "REDIS_URL",
  "API_PORT",
];

const original = new Map();

beforeEach(() => {
  for (const key of ENV_KEYS) original.set(key, process.env[key]);
  process.env.NODE_ENV = "production";
  process.env.JWT_ACCESS_SECRET = "a".repeat(40);
  process.env.AI_WORKER_SHARED_SECRET = "b".repeat(40);
  process.env.AI_WORKER_URL = "http://worker.example.com:8000";
  process.env.MODEL_SECRET_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.WEB_ORIGIN = "https://app.example.com,https://admin.example.com";
  process.env.DATABASE_URL = "postgresql://novel:password@db.example.com:5432/novel";
  process.env.REDIS_URL = "rediss://:password@redis.example.com:6379";
  process.env.API_PORT = "4000";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = original.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  original.clear();
});

test("accepts a complete valid production configuration", () => {
  assert.doesNotThrow(() => validateProductionEnvironment());
});

test("rejects missing or placeholder production secrets", () => {
  process.env.JWT_ACCESS_SECRET = "replace-with-a-long-random-value";
  assert.throws(() => validateProductionEnvironment(), /JWT_ACCESS_SECRET/);
});

test("rejects short JWT and worker secrets", () => {
  process.env.JWT_ACCESS_SECRET = "too-short";
  assert.throws(() => validateProductionEnvironment(), /JWT_ACCESS_SECRET/);
  process.env.JWT_ACCESS_SECRET = "a".repeat(40);
  process.env.AI_WORKER_SHARED_SECRET = "short";
  assert.throws(() => validateProductionEnvironment(), /AI_WORKER_SHARED_SECRET/);
});

test("requires a canonical base64 AES-256 key", () => {
  process.env.MODEL_SECRET_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
  assert.throws(() => validateProductionEnvironment(), /exactly 32 bytes/);
  process.env.MODEL_SECRET_ENCRYPTION_KEY = "not-base64!";
  assert.throws(() => validateProductionEnvironment(), /valid base64/);
});

test("rejects wildcard, path, and non-HTTPS production origins", () => {
  process.env.WEB_ORIGIN = "https://*.example.com";
  assert.throws(() => validateProductionEnvironment(), /WEB_ORIGIN/);
  process.env.WEB_ORIGIN = "https://app.example.com/path";
  assert.throws(() => validateProductionEnvironment(), /WEB_ORIGIN/);
  process.env.WEB_ORIGIN = "http://app.example.com";
  assert.throws(() => validateProductionEnvironment(), /WEB_ORIGIN/);
});

test("validates PostgreSQL and Redis URL schemes", () => {
  process.env.DATABASE_URL = "mysql://db.example.com/novel";
  assert.throws(() => validateProductionEnvironment(), /DATABASE_URL/);
  process.env.DATABASE_URL = "postgresql://novel:password@db.example.com:5432/novel";
  process.env.REDIS_URL = "http://redis.example.com";
  assert.throws(() => validateProductionEnvironment(), /REDIS_URL/);
});

test("rejects invalid API ports", () => {
  process.env.API_PORT = "70000";
  assert.throws(() => validateProductionEnvironment(), /API_PORT/);
  process.env.API_PORT = "not-a-port";
  assert.throws(() => validateProductionEnvironment(), /API_PORT/);
});

test("does not require production-only secrets in development", () => {
  process.env.NODE_ENV = "development";
  for (const key of ENV_KEYS.slice(1)) delete process.env[key];
  assert.doesNotThrow(() => validateProductionEnvironment());
});
