import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { ChaptersService } = require("../dist/chapters/chapters.service.js");

function makeService({ currentVersion = 2, target = { title: "Old title", content: "<p>Old text</p>", wordCount: 8 } } = {}) {
  const current = {
    id: "chapter-1",
    projectId: "project-1",
    title: "Current title",
    content: "<p>Current text</p>",
    sortOrder: 1,
    status: "DRAFT",
    version: currentVersion,
    wordCount: 12,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  };
  const snapshots = [];
  const tx = {
    $queryRaw: async () => [{ id: "project-1" }],
    chapter: {
      findFirst: async () => current,
      updateMany: async ({ where, data }) => {
        if (current.version !== where.version) return { count: 0 };
        current.title = data.title;
        current.content = data.content;
        current.wordCount = data.wordCount;
        current.version += data.version.increment;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => current,
    },
    chapterVersion: {
      findFirst: async () => target,
      create: async ({ data }) => { snapshots.push(data); return data; },
    },
  };
  const prisma = { $transaction: async (callback) => callback(tx) };
  return { service: new ChaptersService(prisma), current, snapshots };
}

test("restoring a chapter version snapshots current content and increments the version atomically", async () => {
  const { service, current, snapshots } = makeService();

  const restored = await service.restore("user-1", "project-1", "chapter-1", 1, {
    expectedVersion: 2,
  });

  assert.equal(restored.title, "Old title");
  assert.equal(restored.content, "<p>Old text</p>");
  assert.equal(restored.wordCount, 8);
  assert.equal(restored.version, 3);
  assert.equal(current.version, 3);
  assert.deepEqual(snapshots, [{
    chapterId: "chapter-1",
    version: 2,
    title: "Current title",
    content: "<p>Current text</p>",
    wordCount: 12,
  }]);
});

test("restoring with a stale expectedVersion returns conflict without writing a snapshot", async () => {
  const { service, snapshots } = makeService({ currentVersion: 3 });

  await assert.rejects(
    service.restore("user-1", "project-1", "chapter-1", 1, { expectedVersion: 2 }),
    (error) => error.getStatus() === 409,
  );
  assert.equal(snapshots.length, 0);
});

test("restoring a missing historical version returns not found without changing the chapter", async () => {
  const { service, current, snapshots } = makeService({ target: null });

  await assert.rejects(
    service.restore("user-1", "project-1", "chapter-1", 99, { expectedVersion: 2 }),
    (error) => error.getStatus() === 404,
  );
  assert.equal(current.version, 2);
  assert.equal(snapshots.length, 0);
});
