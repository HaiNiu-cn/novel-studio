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


test("exports a complete owner-scoped JSON archive with chapter versions and story data", async () => {
  let query;
  const archiveProject = {
    title: "完整作品",
    chapters: [{ id: "chapter-1", title: "第一章", versions: [{ version: 1, content: "旧稿" }] }],
    outlineNodes: [{ title: "开端" }],
    storyEntities: [{ name: "主角", states: [{ label: "初始状态" }] }],
    timelineEvents: [{ title: "相遇" }],
    storyMemories: [{ title: "伏笔" }],
  };
  const prisma = { project: { findFirst: async (args) => { query = args; return archiveProject; } } };
  const service = new ProjectsService(prisma);
  const archive = await service.exportArchive("owner-1", "project-1");
  assert.deepEqual(query.where, { id: "project-1", ownerId: "owner-1", status: { not: "DELETED" } });
  assert.equal(archive.format, "novel-studio-project-archive");
  assert.equal(archive.schemaVersion, 1);
  assert.equal(archive.project.chapters[0].id, "chapter-1");
  assert.equal(archive.project.chapters[0].versions[0].content, "旧稿");
  assert.equal(archive.project.storyEntities[0].states[0].label, "初始状态");
  assert.equal(archive.project.timelineEvents[0].title, "相遇");
  assert.equal(archive.project.storyMemories[0].title, "伏笔");
});

test("project archive export hides projects owned by another user", async () => {
  const service = new ProjectsService({ project: { findFirst: async () => null } });
  await assert.rejects(() => service.exportArchive("other-user", "project-1"), /作品不存在/);
});
