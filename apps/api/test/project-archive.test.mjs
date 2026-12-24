import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ProjectsService } = require("../dist/projects/projects.service.js");

test("project list is owner-scoped and includes active and archived but excludes deleted", async () => {
  let query;
  const prisma = { project: { findMany: async (args) => { query = args; return []; } } };
  const service = new ProjectsService(prisma);
  await service.list("owner-1");
  assert.deepEqual(query.where, { ownerId: "owner-1", status: { not: "DELETED" } });
});

test("archive and restore only update a non-deleted project owned by the caller", async () => {
  const updates = [];
  const prisma = {
    project: {
      updateMany: async (args) => { updates.push(args); return { count: 1 }; },
      findFirst: async () => ({ id: "project-1", status: "ARCHIVED" }),
    },
  };
  const service = new ProjectsService(prisma);
  await service.update("owner-1", "project-1", { status: "ARCHIVED" });
  assert.deepEqual(updates[0].where, { id: "project-1", ownerId: "owner-1", status: { not: "DELETED" } });
  assert.deepEqual(updates[0].data, { status: "ARCHIVED" });
  await service.update("owner-1", "project-1", { status: "ACTIVE" });
  assert.deepEqual(updates[1].data, { status: "ACTIVE" });
});

test("archive returns not found for another user's or deleted project", async () => {
  const prisma = { project: { updateMany: async () => ({ count: 0 }) } };
  const service = new ProjectsService(prisma);
  await assert.rejects(() => service.update("other-user", "project-1", { status: "ARCHIVED" }), /作品不存在/);
});
