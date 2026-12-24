CREATE TYPE "StoryMemoryType" AS ENUM ('MEMORY', 'FORESHADOWING');
CREATE TYPE "StoryMemoryStatus" AS ENUM ('ACTIVE', 'RESOLVED');

CREATE TABLE "StoryMemory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "chapterId" TEXT,
    "type" "StoryMemoryType" NOT NULL,
    "status" "StoryMemoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StoryMemory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StoryMemory_projectId_type_status_sortOrder_idx" ON "StoryMemory"("projectId", "type", "status", "sortOrder");
CREATE INDEX "StoryMemory_chapterId_idx" ON "StoryMemory"("chapterId");

ALTER TABLE "StoryMemory" ADD CONSTRAINT "StoryMemory_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoryMemory" ADD CONSTRAINT "StoryMemory_chapterId_fkey"
  FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
