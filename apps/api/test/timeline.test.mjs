import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { TimelineService } = require("../dist/timeline/timeline.service.js");

function makeService({ events = [], projectExists = true } = {}) {
  const calls = { locks: 0, creates: [], updates: [], deletes: [], listWhere: null };
  const tx = {
    $queryRaw: async () => { calls.locks += 1; return projectExists ? [{ id: "project-1" }] : []; },
    timelineEvent: {
      findFirst: async (args) => {
        if (args.orderBy) return events.slice().sort((a, b) => b.sortOrder - a.sortOrder)[0] ?? null;
        return events.find((event) => event.id === args.where.id) ?? null;
      },
      create: async ({ data }) => { calls.creates.push(data); return { id: "event-new", ...data }; },
      update: async ({ data }) => { calls.updates.push(data); return { id: "event-1", ...data }; },
      deleteMany: async (args) => { calls.deletes.push(args); return { count: 1 }; },
    },
  };
  const prisma = {
    $transaction: async (callback) => callback(tx),
    timelineEvent: { findMany: async (args) => { calls.listWhere = args.where; return events; } },
  };
  return { service: new TimelineService(prisma), calls };
}

test("timeline listing is scoped to the owning user and excludes deleted projects", async () => {
  const { service, calls } = makeService();
  await service.list("owner-1", "project-1");
  assert.deepEqual(calls.listWhere, { projectId: "project-1", project: { ownerId: "owner-1", status: { not: "DELETED" } } });
});

test("timeline creation appends after the last sort order under a project lock", async () => {
  const { service, calls } = makeService({ events: [{ id: "old", sortOrder: 4 }] });
  const result = await service.create("owner-1", "project-1", { title: "雾港失踪案", storyDate: "帝国历 302 年", summary: "第一起案件" });
  assert.equal(calls.locks, 1);
  assert.deepEqual(calls.creates[0], { projectId: "project-1", title: "雾港失踪案", storyDate: "帝国历 302 年", summary: "第一起案件", sortOrder: 5 });
  assert.equal(result.id, "event-new");
});

test("timeline creation rejects another user's or deleted project", async () => {
  const { service } = makeService({ projectExists: false });
  await assert.rejects(() => service.create("other-user", "project-1", { title: "private event" }), /作品不存在/);
});

test("timeline update and delete require a matching project-owned event", async () => {
  const { service, calls } = makeService({ events: [{ id: "event-1", projectId: "project-1", title: "旧标题", storyDate: "", summary: "", sortOrder: 0 }] });
  await service.update("owner-1", "project-1", "event-1", { title: "新标题" });
  assert.equal(calls.updates[0].title, "新标题");
  await service.delete("owner-1", "project-1", "event-1");
  assert.deepEqual(calls.deletes[0].where, { id: "event-1", projectId: "project-1" });
});
