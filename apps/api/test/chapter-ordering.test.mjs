import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ChaptersService } = require("../dist/chapters/chapters.service.js");

function makeService({ chapters = [], projectExists = true } = {}) {
  const calls = { locks: 0, updates: [] };
  const tx = {
    $queryRaw: async () => { calls.locks += 1; return projectExists ? [{ id: "project-1" }] : []; },
    chapter: {
      findFirst: async ({ where }) => chapters.find((chapter) => chapter.id === where.id) ?? null,
      findMany: async () => chapters.slice().sort((a, b) => a.sortOrder - b.sortOrder),
      update: async ({ where, data }) => {
        calls.updates.push({ where, data });
        return { ...chapters.find((chapter) => chapter.id === where.id), ...data };
      },
    },
  };
  const prisma = { $transaction: async (callback) => callback(tx) };
  return { service: new ChaptersService(prisma), calls };
}

test("chapter reorder swaps adjacent chapters under the owning project lock", async () => {
  const chapters = [
    { id: "chapter-1", projectId: "project-1", sortOrder: 0 },
    { id: "chapter-2", projectId: "project-1", sortOrder: 1 },
    { id: "chapter-3", projectId: "project-1", sortOrder: 2 },
  ];
  const { service, calls } = makeService({ chapters });
  const result = await service.reorder("owner-1", "project-1", "chapter-2", "DOWN");
  assert.equal(calls.locks, 1);
  assert.deepEqual(calls.updates, [
    { where: { id: "chapter-2" }, data: { sortOrder: 3 } },
    { where: { id: "chapter-3" }, data: { sortOrder: 1 } },
    { where: { id: "chapter-2" }, data: { sortOrder: 2 } },
  ]);
  assert.deepEqual(result, { moved: true, id: "chapter-2", sortOrder: 2 });
});

test("chapter reorder is a no-op at boundaries", async () => {
  const chapters = [{ id: "only", projectId: "project-1", sortOrder: 0 }];
  const { service, calls } = makeService({ chapters });
  assert.deepEqual(await service.reorder("owner-1", "project-1", "only", "UP"), { moved: false, id: "only", sortOrder: 0 });
  assert.equal(calls.updates.length, 0);
});

test("chapter reorder rejects a missing chapter or inaccessible project", async () => {
  const missing = makeService({ chapters: [] });
  await assert.rejects(() => missing.service.reorder("owner-1", "project-1", "missing", "UP"), /章节不存在/);
  const foreign = makeService({ projectExists: false });
  await assert.rejects(() => foreign.service.reorder("other-user", "project-1", "chapter-1", "DOWN"), /作品不存在/);
});
