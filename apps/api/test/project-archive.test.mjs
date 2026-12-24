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


test("duplicate preserves orphaned and cyclic outline nodes without recursion loops", async () => {
  const createdNodes = [];
  let nextId = 0;
  const sourceNodes = [
    { id: "root", parentId: null, title: "根节点", summary: "", sortOrder: 1 },
    { id: "child", parentId: "root", title: "子节点", summary: "", sortOrder: 2 },
    { id: "orphan", parentId: "missing-parent", title: "孤立节点", summary: "", sortOrder: 3 },
    { id: "cycle-a", parentId: "cycle-b", title: "循环 A", summary: "", sortOrder: 4 },
    { id: "cycle-b", parentId: "cycle-a", title: "循环 B", summary: "", sortOrder: 5 },
    { id: "self", parentId: "self", title: "自引用节点", summary: "", sortOrder: 6 },
  ];
  const tx = {
    $queryRaw: async () => [{ id: "project-1" }],
    project: {
      findFirst: async () => ({
        title: "作品",
        description: null,
        genre: null,
        chapters: [],
        outlineNodes: sourceNodes,
        storyEntities: [],
        storyMemories: [],
        timelineEvents: [],
      }),
      create: async () => ({ id: "copy-1", title: "作品（副本）", chapters: [] }),
    },
    outlineNode: {
      create: async ({ data }) => {
        createdNodes.push(data);
        return { id: "copy-node-" + (++nextId) };
      },
    },
  };
  const service = new ProjectsService({ $transaction: (callback) => callback(tx) });
  await service.duplicate("owner-1", "project-1");
  assert.equal(createdNodes.length, sourceNodes.length);
  assert.deepEqual(
    createdNodes.map((node) => node.title).sort(),
    sourceNodes.map((node) => node.title).sort(),
  );
  assert.equal(createdNodes.find((node) => node.title === "孤立节点").parentId, null);
  assert.equal(createdNodes.find((node) => node.title === "自引用节点").parentId, null);
  assert.ok(createdNodes.find((node) => node.title === "循环 A").parentId === null ||
    createdNodes.find((node) => node.title === "循环 B").parentId === null);
});
