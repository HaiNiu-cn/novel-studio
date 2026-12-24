import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { StoryBibleService } = require("../dist/story-bible/story-bible.service.js");

function makeService({ nodes = [], entities = [], projectExists = true } = {}) {
  const calls = { outlineCreates: [], outlineUpdates: [], outlineReorders: [], entityCreates: [], entityUpdates: [], stateCreates: [], stateUpdates: [], stateDeletes: [], memoryCreates: [], memoryUpdates: [], memoryDeletes: [], rawLocks: 0 };
  const tx = {
    $queryRaw: async () => { calls.rawLocks += 1; return projectExists ? [{ id: "project-1" }] : []; },
    outlineNode: {
      findFirst: async (args) => {
        if (args.where.id) return nodes.find((node) => node.id === args.where.id) ?? null;
        if (args.orderBy) return nodes.filter((node) => node.parentId === args.where.parentId).sort((a, b) => b.sortOrder - a.sortOrder)[0] ?? null;
        return null;
      },
      create: async ({ data }) => { calls.outlineCreates.push(data); return { id: "new-node", ...data }; },
      update: async ({ where, data }) => { calls.outlineUpdates.push(data); calls.outlineReorders.push({ where, data }); return { id: where.id, ...data }; },
      findMany: async ({ where }) => nodes.filter((node) => node.projectId === where.projectId && node.parentId === where.parentId).sort((a, b) => a.sortOrder - b.sortOrder).map(({ id, sortOrder }) => ({ id, sortOrder })),
    },
    storyEntity: {
      findFirst: async ({ where }) => where.id === "character-1" && where.type === "CHARACTER" ? { id: "character-1" } : null,
      create: async ({ data }) => { calls.entityCreates.push(data); return { id: "entity-new", ...data }; },
    },
    chapter: { findFirst: async ({ where }) => where.id === "chapter-1" && where.projectId === "project-1" ? { id: "chapter-1" } : null },
    characterState: {
      findFirst: async ({ where }) => where.id === "state-1" ? { id: "state-1" } : null,
      create: async ({ data }) => { calls.stateCreates.push(data); return { id: "state-new", ...data }; },
      update: async ({ where, data }) => { calls.stateUpdates.push({ where, data }); return { id: where.id, ...data }; },
      findUniqueOrThrow: async ({ where }) => ({ id: where.id }),
      deleteMany: async (args) => { calls.stateDeletes.push(args); return { count: 1 }; },
    },
    storyMemory: {
      findFirst: async ({ where }) => where.id === "memory-1" ? { id: "memory-1" } : null,
      create: async ({ data }) => { calls.memoryCreates.push(data); return { id: "memory-new", ...data }; },
      update: async ({ where, data }) => { calls.memoryUpdates.push({ where, data }); return { id: where.id, ...data }; },
      deleteMany: async (args) => { calls.memoryDeletes.push(args); return { count: 1 }; },
    },
  };
  const prisma = {
    $transaction: async (callback) => callback(tx),
    outlineNode: {
      findMany: async (args) => { calls.outlineListWhere = args.where; return []; },
      deleteMany: async (args) => { calls.outlineDeleteWhere = args.where; return { count: 1 }; },
    },
    storyEntity: {
      findMany: async (args) => { calls.entityListWhere = args.where; return []; },
      updateMany: async (args) => { calls.entityUpdates.push(args); return { count: 1 }; },
      findUniqueOrThrow: async ({ where }) => ({ id: where.id }),
      deleteMany: async (args) => { calls.entityDeleteWhere = args.where; return { count: 1 }; },
    },
    characterState: { findMany: async (args) => { calls.stateListWhere = args.where; return []; } },
    storyMemory: { findMany: async (args) => { calls.memoryListWhere = args.where; return []; } },
  };
  return { service: new StoryBibleService(prisma), calls, tx };
}

test("outline listing is scoped to the owner and excludes deleted projects", async () => {
  const { service, calls } = makeService();
  await service.listOutline("owner-1", "project-1");
  assert.deepEqual(calls.outlineListWhere, { projectId: "project-1", project: { ownerId: "owner-1", status: { not: "DELETED" } } });
});

test("outline creation validates the parent belongs to the same project", async () => {
  const { service, calls } = makeService();
  await service.createOutline("owner-1", "project-1", { title: "Act I", summary: "Opening", parentId: null });
  assert.equal(calls.rawLocks, 1);
  assert.deepEqual(calls.outlineCreates[0], { projectId: "project-1", parentId: null, title: "Act I", summary: "Opening", sortOrder: 0 });
});

test("outline cannot be moved below itself or one of its descendants", async () => {
  const nodes = [
    { id: "node-1", projectId: "project-1", parentId: null, title: "A", summary: "", sortOrder: 0 },
    { id: "child-1", projectId: "project-1", parentId: "node-1", title: "B", summary: "", sortOrder: 0 },
  ];
  const { service } = makeService({ nodes });
  await assert.rejects(
    () => service.updateOutline("owner-1", "project-1", "node-1", { parentId: "child-1" }),
    /不能将节点移动到自己的子级之下/,
  );
});

test("story bible entries are owner-scoped and retain typed content", async () => {
  const { service, calls } = makeService();
  await service.createEntity("owner-1", "project-1", {
    type: "CHARACTER", name: "林澈", description: "主角", details: "来自北境",
  });
  assert.equal(calls.rawLocks, 1);
  assert.deepEqual(calls.entityCreates[0], {
    projectId: "project-1", type: "CHARACTER", name: "林澈",
    description: "主角", details: "来自北境", sortOrder: 0,
  });
  await service.listEntities("owner-1", "project-1");
  assert.deepEqual(calls.entityListWhere, { projectId: "project-1", project: { ownerId: "owner-1", status: { not: "DELETED" } } });
});

test("story outline creation rejects deleted or foreign projects", async () => {
  const { service } = makeService({ projectExists: false });
  await assert.rejects(
    () => service.createOutline("other-user", "project-1", { title: "Private outline" }),
    /作品不存在/,
  );
});

test("outline sibling reorder swaps adjacent sort positions atomically under the project lock", async () => {
  const nodes = [
    { id: "first", projectId: "project-1", parentId: null, sortOrder: 0 },
    { id: "second", projectId: "project-1", parentId: null, sortOrder: 1 },
    { id: "child", projectId: "project-1", parentId: "first", sortOrder: 0 },
  ];
  const { service, calls } = makeService({ nodes });
  const result = await service.reorderOutline("owner-1", "project-1", "second", "UP");
  assert.equal(calls.rawLocks, 1);
  assert.deepEqual(calls.outlineReorders, [
    { where: { id: "second" }, data: { sortOrder: 2 } },
    { where: { id: "first" }, data: { sortOrder: 1 } },
    { where: { id: "second" }, data: { sortOrder: 0 } },
  ]);
  assert.deepEqual(result, { moved: true, id: "second", sortOrder: 0 });
});

test("outline sibling reorder is a no-op at the edge and cannot access a foreign project", async () => {
  const nodes = [{ id: "only", projectId: "project-1", parentId: null, sortOrder: 0 }];
  const { service } = makeService({ nodes });
  assert.deepEqual(await service.reorderOutline("owner-1", "project-1", "only", "UP"), { moved: false, id: "only", sortOrder: 0 });
  const foreign = makeService({ projectExists: false });
  await assert.rejects(() => foreign.service.reorderOutline("other-user", "project-1", "only", "DOWN"), /作品不存在/);
});

test("character state creation validates character and optional chapter within the locked project", async () => {
  const { service, calls } = makeService();
  const result = await service.createCharacterState("owner-1", "project-1", "character-1", { label: "受伤状态", description: "左臂骨折", chapterId: "chapter-1" });
  assert.equal(calls.rawLocks, 1);
  assert.deepEqual(calls.stateCreates[0], { characterId: "character-1", chapterId: "chapter-1", label: "受伤状态", description: "左臂骨折", sortOrder: 0 });
  assert.equal(result.id, "state-new");
});

test("character state listing is owner-scoped through its character and project", async () => {
  const { service, calls } = makeService();
  await service.listCharacterStates("owner-1", "project-1", "character-1");
  assert.deepEqual(calls.stateListWhere, { characterId: "character-1", character: { projectId: "project-1", type: "CHARACTER", project: { ownerId: "owner-1", status: { not: "DELETED" } } } });
});

test("character state rejects chapters from another project and scopes updates/deletes", async () => {
  const { service, calls } = makeService();
  await assert.rejects(() => service.createCharacterState("owner-1", "project-1", "character-1", { label: "状态", chapterId: "foreign-chapter" }), /关联章节不属于当前作品/);
  await service.updateCharacterState("owner-1", "project-1", "character-1", "state-1", { label: "新状态", chapterId: null });
  assert.deepEqual(calls.stateUpdates[0], { where: { id: "state-1" }, data: { label: "新状态", chapterId: null } });
  await service.deleteCharacterState("owner-1", "project-1", "character-1", "state-1");
  assert.deepEqual(calls.stateDeletes[0].where, { id: "state-1", characterId: "character-1", character: { projectId: "project-1", type: "CHARACTER" } });
});

test("story memories are listed with owner scope and created under the project lock", async () => {
  const { service, calls } = makeService();
  await service.listStoryMemories("owner-1", "project-1");
  assert.deepEqual(calls.memoryListWhere, { projectId: "project-1", project: { ownerId: "owner-1", status: { not: "DELETED" } } });
  const result = await service.createStoryMemory("owner-1", "project-1", { type: "FORESHADOWING", title: "钟楼三声", content: "第三幕回收", chapterId: "chapter-1" });
  assert.equal(calls.rawLocks, 1);
  assert.deepEqual(calls.memoryCreates[0], { projectId: "project-1", chapterId: "chapter-1", type: "FORESHADOWING", status: "ACTIVE", title: "钟楼三声", content: "第三幕回收", sortOrder: 0 });
  assert.equal(result.id, "memory-new");
});

test("story memories reject foreign chapter links and scope updates and deletes", async () => {
  const { service, calls } = makeService();
  await assert.rejects(() => service.createStoryMemory("owner-1", "project-1", { type: "MEMORY", title: "私密线索", chapterId: "foreign-chapter" }), /关联章节不属于当前作品/);
  await service.updateStoryMemory("owner-1", "project-1", "memory-1", { status: "RESOLVED", chapterId: null });
  assert.deepEqual(calls.memoryUpdates[0], { where: { id: "memory-1" }, data: { status: "RESOLVED", chapterId: null } });
  await service.deleteStoryMemory("owner-1", "project-1", "memory-1");
  assert.deepEqual(calls.memoryDeletes[0].where, { id: "memory-1", projectId: "project-1" });
});
