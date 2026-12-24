import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ProjectsService } = require("../dist/projects/projects.service.js");

function makeService({ rows = [{ id: "source-1" }], source } = {}) {
  const calls = { lock: false, find: null, create: null, storyEntities: [], outlineNodes: [], timelineEvents: [] };
  const tx = {
    $queryRaw: async () => { calls.lock = true; return rows; },
    project: {
      findFirst: async (args) => { calls.find = args; return source; },
      create: async (args) => { calls.create = args; return { id: "copy-1", ...args.data, chapters: args.data.chapters.create.map((chapter, index) => ({ id: `copy-chapter-${index + 1}`, sortOrder: chapter.sortOrder })), _count: { chapters: args.data.chapters.create.length } }; },
    },
    storyEntity: {
      create: async ({ data }) => { calls.storyEntities.push(data); return { id: "copy-entity-" + calls.storyEntities.length, ...data }; },
    },
    timelineEvent: {
      createMany: async ({ data }) => { calls.timelineEvents.push(...data); return { count: data.length }; },
    },
    storyMemory: {
      createMany: async ({ data }) => { calls.storyMemories = data; return { count: data.length }; },
    },
    outlineNode: {
      create: async ({ data }) => {
        const id = "copy-node-" + (calls.outlineNodes.length + 1);
        calls.outlineNodes.push({ id, ...data });
        return { id };
      },
    },
  };
  const prisma = { $transaction: (callback) => callback(tx) };
  return { service: new ProjectsService(prisma), calls };
}

test("duplicates only an owned non-deleted source, preserving chapter content and order", async () => {
  const source = {
    title: "星海",
    description: "故事简介",
    genre: "科幻",
    chapters: [
      { id: "chapter-source-1", title: "第一章", content: "<p>开场</p>", sortOrder: 1, wordCount: 2, status: "COMPLETED" },
      { id: "chapter-source-2", title: "第二章", content: "继续", sortOrder: 2, wordCount: 2, status: "DRAFT" },
    ],
    outlineNodes: [
      { id: "outline-1", parentId: null, title: "第一幕", summary: "开端", sortOrder: 0 },
      { id: "outline-2", parentId: "outline-1", title: "相遇", summary: "主角登场", sortOrder: 0 },
    ],
    storyEntities: [
      { type: "CHARACTER", name: "林澈", description: "主角", details: "北境来客", sortOrder: 0, states: [{ label: "受伤", description: "左臂骨折", sortOrder: 0 }] },
    ],
    timelineEvents: [{ storyDate: "帝国历 302 年", title: "雾港失踪案", summary: "主线开启", sortOrder: 0 }],
    storyMemories: [{ type: "FORESHADOWING", status: "ACTIVE", title: "钟楼三声", content: "第三幕回收", sortOrder: 0, chapterId: "chapter-source-2" }],
  };
  const { service, calls } = makeService({ source });
  const result = await service.duplicate("owner-1", "source-1");
  assert.equal(calls.lock, true);
  assert.deepEqual(calls.find.where, { id: "source-1", ownerId: "owner-1", status: { not: "DELETED" } });
  assert.equal(calls.create.data.ownerId, "owner-1");
  assert.equal(calls.create.data.title, "星海（副本）");
  assert.equal(calls.create.data.status, "ACTIVE");
  assert.deepEqual(calls.create.data.chapters.create, source.chapters.map(({ id, ...chapter }) => chapter));
  assert.deepEqual(calls.storyEntities, [{ projectId: "copy-1", type: "CHARACTER", name: "林澈", description: "主角", details: "北境来客", sortOrder: 0, states: { create: [{ label: "受伤", description: "左臂骨折", sortOrder: 0 }] } }]);
  assert.deepEqual(calls.timelineEvents, [{ projectId: "copy-1", ...source.timelineEvents[0] }]);
  assert.deepEqual(calls.storyMemories, [{ projectId: "copy-1", type: "FORESHADOWING", status: "ACTIVE", title: "钟楼三声", content: "第三幕回收", sortOrder: 0, chapterId: "copy-chapter-2" }]);
  assert.deepEqual(calls.outlineNodes.map(({ id, ...node }) => node), [
    { projectId: "copy-1", parentId: null, title: "第一幕", summary: "开端", sortOrder: 0 },
    { projectId: "copy-1", parentId: "copy-node-1", title: "相遇", summary: "主角登场", sortOrder: 0 },
  ]);
  assert.equal(result.id, "copy-1");
});

test("does not query or copy a source that fails the owner/deletion lock", async () => {
  const { service, calls } = makeService({ rows: [] });
  await assert.rejects(() => service.duplicate("other-user", "source-1"), /作品不存在/);
  assert.equal(calls.find, null);
  assert.equal(calls.create, null);
});

test("rejects a source that disappears after the ownership lock query", async () => {
  const { service, calls } = makeService({ source: null });
  await assert.rejects(() => service.duplicate("owner-1", "source-1"), /作品不存在/);
  assert.equal(calls.create, null);
});

test("truncates duplicate titles by Unicode code point without splitting surrogate pairs", async () => {
  const source = { title: "😀".repeat(120), description: null, genre: null, chapters: [], outlineNodes: [], storyEntities: [], timelineEvents: [], storyMemories: [] };
  const { service, calls } = makeService({ source });
  await service.duplicate("owner-1", "source-1");
  const title = calls.create.data.title;
  assert.equal(title, "😀".repeat(114) + "（副本）");
  assert.equal(title.includes("\\uFFFD"), false);
});
