import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ProjectsService } = require("../dist/projects/projects.service.js");

test("rejects unsupported or malformed project archives before opening a transaction", async () => {
  let transactions = 0;
  const service = new ProjectsService({ $transaction: async () => { transactions++; } });
  await assert.rejects(() => service.restoreArchive("owner-1", { format: "other", schemaVersion: 1, project: {} }), /备份格式不受支持/);
  await assert.rejects(() => service.restoreArchive("owner-1", { format: "novel-studio-project-archive", schemaVersion: 1, project: { title: "" } }), /备份数据无效/);
  assert.equal(transactions, 0);
});

test("restores chapters, versions, chapter-linked story data and outline relationships in one transaction", async () => {
  const calls = { chapters: [], entities: [], memories: [], outlines: [], ownerId: null };
  const tx = {
    project: {
      create: async ({ data }) => { calls.ownerId = data.ownerId; return { id: "restored-project" }; },
      findUnique: async () => ({ id: "restored-project", title: "测试作品（导入）", status: "ACTIVE" }),
    },
    chapter: { create: async ({ data }) => { calls.chapters.push(data); return { id: "new-chapter-1" }; } },
    storyEntity: { create: async ({ data }) => { calls.entities.push(data); return { id: "new-entity-1" }; } },
    storyMemory: { createMany: async ({ data }) => { calls.memories.push(...data); } },
    timelineEvent: { createMany: async () => {} },
    outlineNode: { create: async ({ data }) => { calls.outlines.push(data); return { id: "new-outline-" + calls.outlines.length }; } },
  };
  const service = new ProjectsService({ $transaction: async (callback) => callback(tx) });
  const result = await service.restoreArchive("owner-1", {
    format: "novel-studio-project-archive", schemaVersion: 1,
    project: {
      title: "测试作品",
      chapters: [{ id: "old-chapter-1", title: "第一章", content: "正文", sortOrder: 1, status: "DRAFT", version: 2, wordCount: 2,
        versions: [{ version: 1, title: "第一章", content: "旧稿", wordCount: 1 }] }],
      storyEntities: [{ type: "CHARACTER", name: "主角", states: [{ label: "受伤", chapterId: "old-chapter-1" }] }],
      storyMemories: [{ type: "FACT", status: "ACTIVE", title: "伏笔", content: "内容", chapterId: "old-chapter-1" }],
      timelineEvents: [{ title: "相遇" }],
      outlineNodes: [
        { id: "root", title: "根", parentId: null, sortOrder: 1 },
        { id: "child", title: "子", parentId: "root", sortOrder: 2 },
      ],
    },
  });
  assert.equal(result.id, "restored-project");
  assert.equal(calls.ownerId, "owner-1");
  assert.equal(calls.chapters[0].versions.create[0].content, "旧稿");
  assert.equal(calls.entities[0].states.create[0].chapterId, "new-chapter-1");
  assert.equal(calls.memories[0].chapterId, "new-chapter-1");
  assert.equal(calls.outlines.length, 2);
  assert.equal(calls.outlines.find((node) => node.title === "子").parentId, "new-outline-1");
});
