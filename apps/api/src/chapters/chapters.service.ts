import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateChapterDto } from "./dto/create-chapter.dto";
import { UpdateChapterDto } from "./dto/update-chapter.dto";
import { RestoreChapterVersionDto } from "./dto/restore-chapter-version.dto";

function countWords(content: string): number {
  const plainText = content
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  return Array.from(plainText.replace(/\s/g, "")).length;
}

@Injectable()
export class ChaptersService {
  constructor(private readonly prisma: PrismaService) {}

  private async lockOwnedProject(tx: Prisma.TransactionClient, ownerId: string, projectId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Project"
      WHERE "id" = ${projectId}
        AND "ownerId" = ${ownerId}
        AND "status" <> 'DELETED'
      FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException("作品不存在");
  }

  async list(ownerId: string, projectId: string) {
    return this.prisma.chapter.findMany({
      where: { projectId, project: { ownerId, status: { not: "DELETED" } } },
      orderBy: { sortOrder: "asc" },
      select: { id: true, title: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
    });
  }

  async get(ownerId: string, projectId: string, chapterId: string) {
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: chapterId, projectId, project: { ownerId, status: { not: "DELETED" } } },
      select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
    });
    if (!chapter) throw new NotFoundException("章节不存在");
    return chapter;
  }

  async create(ownerId: string, projectId: string, input: CreateChapterDto) {
    return this.prisma.$transaction(async (tx) => {
      // Lock the parent row so concurrent creates serialize sortOrder allocation
      // and project soft-deletion cannot race a chapter write.
      await this.lockOwnedProject(tx, ownerId, projectId);
      const last = await tx.chapter.findFirst({
        where: { projectId },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      const content = input.content ?? "";
      return tx.chapter.create({
        data: {
          projectId,
          title: input.title.trim(),
          content,
          wordCount: countWords(content),
          sortOrder: (last?.sortOrder ?? 0) + 1,
        },
        select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async update(ownerId: string, projectId: string, chapterId: string, input: UpdateChapterDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, ownerId, projectId);
      const current = await tx.chapter.findFirst({ where: { id: chapterId, projectId } });
      if (!current) throw new NotFoundException("章节不存在");
      if (current.version !== input.expectedVersion) {
        throw new ConflictException({
          message: "章节已被其他操作修改，请刷新后重试",
          expectedVersion: input.expectedVersion,
          currentVersion: current.version,
        });
      }

      const nextContent = input.content ?? current.content;
      const changed = await tx.chapter.updateMany({
        where: { id: chapterId, projectId, version: input.expectedVersion },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          ...(input.content !== undefined ? { content: input.content, wordCount: countWords(nextContent) } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException("章节版本冲突，请刷新后重试");
      }

      await tx.chapterVersion.create({
        data: {
          chapterId: current.id,
          version: current.version,
          title: current.title,
          content: current.content,
          wordCount: current.wordCount,
        },
      });

      return tx.chapter.findUniqueOrThrow({
        where: { id: chapterId },
        select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async reorder(ownerId: string, projectId: string, chapterId: string, direction: "UP" | "DOWN") {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, ownerId, projectId);
      const current = await tx.chapter.findFirst({ where: { id: chapterId, projectId }, select: { id: true, sortOrder: true } });
      if (!current) throw new NotFoundException("章节不存在");
      const siblings = await tx.chapter.findMany({
        where: { projectId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      const index = siblings.findIndex((item) => item.id === chapterId);
      const neighbor = siblings[index + (direction === "UP" ? -1 : 1)];
      if (!neighbor) return { moved: false, id: chapterId, sortOrder: current.sortOrder };
      const temporaryOrder = siblings.reduce((maximum, item) => Math.max(maximum, item.sortOrder), 0) + 1;
      await tx.chapter.update({ where: { id: current.id }, data: { sortOrder: temporaryOrder } });
      await tx.chapter.update({ where: { id: neighbor.id }, data: { sortOrder: current.sortOrder } });
      const moved = await tx.chapter.update({ where: { id: current.id }, data: { sortOrder: neighbor.sortOrder } });
      return { moved: true, id: moved.id, sortOrder: moved.sortOrder };
    });
  }

  async restore(
    ownerId: string,
    projectId: string,
    chapterId: string,
    targetVersion: number,
    input: RestoreChapterVersionDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwnedProject(tx, ownerId, projectId);
      const current = await tx.chapter.findFirst({ where: { id: chapterId, projectId } });
      if (!current) throw new NotFoundException("章节不存在");
      if (current.version !== input.expectedVersion) {
        throw new ConflictException({
          message: "章节已被其他操作修改，请刷新后重试",
          expectedVersion: input.expectedVersion,
          currentVersion: current.version,
        });
      }

      const target = await tx.chapterVersion.findFirst({
        where: { chapterId, version: targetVersion },
        select: { title: true, content: true, wordCount: true },
      });
      if (!target) throw new NotFoundException("历史版本不存在");

      await tx.chapterVersion.create({
        data: {
          chapterId: current.id,
          version: current.version,
          title: current.title,
          content: current.content,
          wordCount: current.wordCount,
        },
      });

      const changed = await tx.chapter.updateMany({
        where: { id: chapterId, projectId, version: input.expectedVersion },
        data: {
          title: target.title,
          content: target.content,
          wordCount: target.wordCount,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("章节版本冲突，请刷新后重试");

      return tx.chapter.findUniqueOrThrow({
        where: { id: chapterId },
        select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async history(ownerId: string, projectId: string, chapterId: string) {
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: chapterId, projectId, project: { ownerId, status: { not: "DELETED" } } },
      select: { id: true },
    });
    if (!chapter) throw new NotFoundException("章节不存在");
    return this.prisma.chapterVersion.findMany({
      where: { chapterId },
      orderBy: { version: "desc" },
      select: { id: true, version: true, title: true, wordCount: true, createdAt: true },
    });
  }
}
