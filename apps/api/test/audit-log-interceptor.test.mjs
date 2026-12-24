import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { lastValueFrom, of } from "rxjs";

const require = createRequire(import.meta.url);
const { AuditLogInterceptor } = require("../dist/audit/audit-log.interceptor.js");

function context(method = "POST") {
  const request = {
    method, path: "/api/projects/project-1",
    route: { path: "/projects/:projectId" },
    params: { projectId: "project-1" },
    headers: { "user-agent": "test-agent" },
    ip: "127.0.0.1",
    user: { sub: "user-1" },
    body: { password: "never-log-this", content: "private manuscript" },
  };
  const response = { statusCode: 201 };
  return {
    request,
    response,
    value: {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    },
  };
}

test("audit interceptor records mutation metadata without request bodies", async () => {
  let recorded;
  const interceptor = new AuditLogInterceptor({
    auditLog: { create: async (args) => { recorded = args.data; return args.data; } },
  });
  const ctx = context();
  assert.deepEqual(await lastValueFrom(interceptor.intercept(ctx.value, { handle: () => of({ ok: true }) })), { ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(recorded.userId, "user-1");
  assert.equal(recorded.action, "POST /projects/:projectId");
  assert.equal(recorded.resourceId, "project-1");
  assert.equal(recorded.statusCode, 201);
  assert.equal(JSON.stringify(recorded).includes("never-log-this"), false);
  assert.equal(JSON.stringify(recorded).includes("private manuscript"), false);
});

test("audit interceptor skips read-only and anonymous requests", async () => {
  let writes = 0;
  const interceptor = new AuditLogInterceptor({ auditLog: { create: async () => { writes += 1; } } });
  const read = context("GET");
  await lastValueFrom(interceptor.intercept(read.value, { handle: () => of("ok") }));
  const anonymous = context("DELETE");
  delete anonymous.request.user;
  await lastValueFrom(interceptor.intercept(anonymous.value, { handle: () => of("ok") }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(writes, 0);
});
