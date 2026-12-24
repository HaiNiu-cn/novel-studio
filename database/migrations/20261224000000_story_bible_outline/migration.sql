-- Story outline and story bible
CREATE TYPE "StoryEntityType" AS ENUM ('CHARACTER', 'LOCATION', 'FACTION', 'ITEM', 'CONCEPT', 'EVENT');

CREATE TABLE "OutlineNode" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "parentId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OutlineNode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoryEntity" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "StoryEntityType" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "details" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StoryEntity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OutlineNode_projectId_sortOrder_idx" ON "OutlineNode"("projectId", "sortOrder");
CREATE INDEX "OutlineNode_parentId_sortOrder_idx" ON "OutlineNode"("parentId", "sortOrder");
CREATE INDEX "StoryEntity_projectId_type_sortOrder_idx" ON "StoryEntity"("projectId", "type", "sortOrder");

ALTER TABLE "OutlineNode" ADD CONSTRAINT "OutlineNode_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OutlineNode" ADD CONSTRAINT "OutlineNode_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "OutlineNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StoryEntity" ADD CONSTRAINT "StoryEntity_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
