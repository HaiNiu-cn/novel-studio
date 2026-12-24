import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { Prisma } from "@prisma/client";
import { CreateOutlineNodeDto, UpdateOutlineNodeDto } from "./dto/outline.dto";
import { CreateStoryEntityDto, UpdateStoryEntityDto } from "./dto/story-entity.dto";
import { CreateCharacterStateDto, UpdateCharacterStateDto } from "./dto/character-state.dto";
import { CreateStoryMemoryDto, UpdateStoryMemoryDto } from "./dto/story-memory.dto";

@Injectable()
export class StoryBibleService {
  constructor(private readonly prisma: PrismaService) {}

  private async lockProject(tx: Prisma.TransactionClient, ownerId: string, projectId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Project" WHERE "id" = ${projectId} AND "ownerId" = ${ownerId} AND "status" <> 'DELETED' FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("作品不存在");
  }

  listOutline(ownerId: string, projectId: string) {
    return this.prisma.outlineNode.findMany({
      where: { projectId, project: { ownerId, status: { not: "DELETED" } } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, projectId: true, parentId: true, title: true, summary: true, sortOrder: true, createdAt: true, updatedAt: true },
    });
  }

  async createOutline(ownerId: string, projectId: string, input: CreateOutlineNodeDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      if (input.parentId) {
        const parent = await tx.outlineNode.findFirst({ where: { id: input.parentId, projectId }, select: { id: true } });
        if (!parent) throw new BadRequestException("父级大纲节点不存在");
      }
      const last = await tx.outlineNode.findFirst({ where: { projectId, parentId: input.parentId ?? null }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      return tx.outlineNode.create({
        data: { projectId, parentId: input.parentId ?? null, title: input.title.trim(), summary: input.summary?.trim() ?? "", sortOrder: (last?.sortOrder ?? -1) + 1 },
      });
    });
  }

  async updateOutline(ownerId: string, projectId: string, nodeId: string, input: UpdateOutlineNodeDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.outlineNode.findFirst({ where: { id: nodeId, projectId } });
      if (!current) throw new NotFoundException("大纲节点不存在");
      if (input.parentId !== undefined) {
        if (input.parentId === nodeId) throw new BadRequestException("节点不能成为自己的父级");
        if (input.parentId !== null) {
          const parent = await tx.outlineNode.findFirst({ where: { id: input.parentId, projectId }, select: { id: true } });
          if (!parent) throw new BadRequestException("父级大纲节点不存在");
          let cursor: string | null = parent.id;
          const visited = new Set<string>();
          while (cursor) {
            if (cursor === nodeId) throw new BadRequestException("不能将节点移动到自己的子级之下");
            if (visited.has(cursor)) throw new BadRequestException("大纲层级存在循环引用");
            visited.add(cursor);
            const ancestor: { parentId: string | null } | null = await tx.outlineNode.findFirst({ where: { id: cursor, projectId }, select: { parentId: true } });
            cursor = ancestor?.parentId ?? null;
          }
        }
      }
      return tx.outlineNode.update({
        where: { id: nodeId },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          ...(input.summary !== undefined ? { summary: input.summary.trim() } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
    });
  }

  async reorderOutline(ownerId: string, projectId: string, nodeId: string, direction: "UP" | "DOWN") {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.outlineNode.findFirst({ where: { id: nodeId, projectId } });
      if (!current) throw new NotFoundException("大纲节点不存在");
      const siblings = await tx.outlineNode.findMany({
        where: { projectId, parentId: current.parentId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      const index = siblings.findIndex((item) => item.id === nodeId);
      const neighbor = siblings[index + (direction === "UP" ? -1 : 1)];
      if (!neighbor) return { moved: false, id: nodeId, sortOrder: current.sortOrder };
      // A temporary value prevents collisions if a future schema adds a sibling-order constraint.
      const temporaryOrder = siblings.reduce((maximum, item) => Math.max(maximum, item.sortOrder), 0) + 1;
      await tx.outlineNode.update({ where: { id: current.id }, data: { sortOrder: temporaryOrder } });
      await tx.outlineNode.update({ where: { id: neighbor.id }, data: { sortOrder: current.sortOrder } });
      const moved = await tx.outlineNode.update({ where: { id: current.id }, data: { sortOrder: neighbor.sortOrder } });
      return { moved: true, id: moved.id, sortOrder: moved.sortOrder };
    });
  }
  async deleteOutline(ownerId: string, projectId: string, nodeId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.outlineNode.deleteMany({ where: { id: nodeId, projectId } });
      if (!result.count) throw new NotFoundException("大纲节点不存在");
      return { success: true };
    });
  }

  listEntities(ownerId: string, projectId: string) {
    return this.prisma.storyEntity.findMany({
      where: { projectId, project: { ownerId, status: { not: "DELETED" } } },
      orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  createEntity(ownerId: string, projectId: string, input: CreateStoryEntityDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const last = await tx.storyEntity.findFirst({ where: { projectId, type: input.type }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      return tx.storyEntity.create({ data: {
        projectId, type: input.type, name: input.name.trim(),
        description: input.description?.trim() ?? "", details: input.details?.trim() ?? "",
        sortOrder: (last?.sortOrder ?? -1) + 1,
      } });
    });
  }

  async updateEntity(ownerId: string, projectId: string, entityId: string, input: UpdateStoryEntityDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.storyEntity.updateMany({
        where: { id: entityId, projectId },
        data: {
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined ? { description: input.description.trim() } : {}),
          ...(input.details !== undefined ? { details: input.details.trim() } : {}),
        },
      });
      if (!result.count) throw new NotFoundException("设定条目不存在");
      return tx.storyEntity.findUniqueOrThrow({ where: { id: entityId } });
    });
  }

  listCharacterStates(ownerId: string, projectId: string, entityId: string) {
    return this.prisma.characterState.findMany({
      where: { characterId: entityId, character: { projectId, type: "CHARACTER", project: { ownerId, status: { not: "DELETED" } } } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async createCharacterState(ownerId: string, projectId: string, entityId: string, input: CreateCharacterStateDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const character = await tx.storyEntity.findFirst({ where: { id: entityId, projectId, type: "CHARACTER" }, select: { id: true } });
      if (!character) throw new NotFoundException("人物设定不存在");
      if (input.chapterId) {
        const chapter = await tx.chapter.findFirst({ where: { id: input.chapterId, projectId }, select: { id: true } });
        if (!chapter) throw new BadRequestException("关联章节不属于当前作品");
      }
      const last = await tx.characterState.findFirst({ where: { characterId: entityId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      return tx.characterState.create({ data: {
        characterId: entityId, chapterId: input.chapterId ?? null,
        label: input.label.trim(), description: input.description?.trim() ?? "",
        sortOrder: (last?.sortOrder ?? -1) + 1,
      } });
    });
  }

  async updateCharacterState(ownerId: string, projectId: string, entityId: string, stateId: string, input: UpdateCharacterStateDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.characterState.findFirst({ where: { id: stateId, characterId: entityId, character: { projectId, type: "CHARACTER" } }, select: { id: true } });
      if (!current) throw new NotFoundException("人物状态不存在");
      if (input.chapterId) {
        const chapter = await tx.chapter.findFirst({ where: { id: input.chapterId, projectId }, select: { id: true } });
        if (!chapter) throw new BadRequestException("关联章节不属于当前作品");
      }
      await tx.characterState.update({ where: { id: stateId }, data: {
        ...(input.label !== undefined ? { label: input.label.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.chapterId !== undefined ? { chapterId: input.chapterId } : {}),
      } });
      return tx.characterState.findUniqueOrThrow({ where: { id: stateId } });
    });
  }

  async deleteCharacterState(ownerId: string, projectId: string, entityId: string, stateId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.characterState.deleteMany({ where: { id: stateId, characterId: entityId, character: { projectId, type: "CHARACTER" } } });
      if (!result.count) throw new NotFoundException("人物状态不存在");
      return { success: true };
    });
  }

  listStoryMemories(ownerId: string, projectId: string) {
    return this.prisma.storyMemory.findMany({
      where: { projectId, project: { ownerId, status: { not: "DELETED" } } },
      orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async createStoryMemory(ownerId: string, projectId: string, input: CreateStoryMemoryDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      if (input.chapterId) {
        const chapter = await tx.chapter.findFirst({ where: { id: input.chapterId, projectId }, select: { id: true } });
        if (!chapter) throw new BadRequestException("关联章节不属于当前作品");
      }
      const last = await tx.storyMemory.findFirst({ where: { projectId, type: input.type }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      return tx.storyMemory.create({ data: {
        projectId, chapterId: input.chapterId ?? null, type: input.type, status: input.status ?? "ACTIVE",
        title: input.title.trim(), content: input.content?.trim() ?? "", sortOrder: (last?.sortOrder ?? -1) + 1,
      } });
    });
  }

  async updateStoryMemory(ownerId: string, projectId: string, memoryId: string, input: UpdateStoryMemoryDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.storyMemory.findFirst({ where: { id: memoryId, projectId }, select: { id: true } });
      if (!current) throw new NotFoundException("记忆或伏笔不存在");
      if (input.chapterId) {
        const chapter = await tx.chapter.findFirst({ where: { id: input.chapterId, projectId }, select: { id: true } });
        if (!chapter) throw new BadRequestException("关联章节不属于当前作品");
      }
      return tx.storyMemory.update({ where: { id: memoryId }, data: {
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.content !== undefined ? { content: input.content.trim() } : {}),
        ...(input.chapterId !== undefined ? { chapterId: input.chapterId } : {}),
      } });
    });
  }

  async deleteStoryMemory(ownerId: string, projectId: string, memoryId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.storyMemory.deleteMany({ where: { id: memoryId, projectId } });
      if (!result.count) throw new NotFoundException("记忆或伏笔不存在");
      return { success: true };
    });
  }
  async deleteEntity(ownerId: string, projectId: string, entityId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.storyEntity.deleteMany({ where: { id: entityId, projectId } });
      if (!result.count) throw new NotFoundException("设定条目不存在");
      return { success: true };
    });
  }
}
