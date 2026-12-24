CREATE TABLE "CharacterState" (
    "id" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "chapterId" TEXT,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CharacterState_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CharacterState_characterId_sortOrder_idx" ON "CharacterState"("characterId", "sortOrder");
CREATE INDEX "CharacterState_chapterId_idx" ON "CharacterState"("chapterId");

ALTER TABLE "CharacterState" ADD CONSTRAINT "CharacterState_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "StoryEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CharacterState" ADD CONSTRAINT "CharacterState_chapterId_fkey"
  FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
