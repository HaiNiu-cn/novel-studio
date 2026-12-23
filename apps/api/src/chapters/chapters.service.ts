import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateChapterDto } from "./dto/create-chapter.dto";
import { UpdateChapterDto } from "./dto/update-chapter.dto";

@Injectable()
export class ChaptersService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertProjectOwner(ownerId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      select: { id: true },
    });
    if (!project) throw new NotFoundException("作品不存在");
  }

  async list(ownerId: string, projectId: string) {
    await this.assertProjectOwner(ownerId, projectId);
    return this.prisma.chapter.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, title: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
    });
  }

  async get(ownerId: string, projectId: string, chapterId: string) {
    await this.assertProjectOwner(ownerId, projectId);
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: chapterId, projectId },
      select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
    });
    if (!chapter) throw new NotFoundException("章节不存在");
    return chapter;
  }

  async create(ownerId: string, projectId: string, input: CreateChapterDto) {
    await this.assertProjectOwner(ownerId, projectId);
    const last = await this.prisma.chapter.findFirst({
      where: { projectId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const content = input.content ?? "";
    return this.prisma.chapter.create({
      data: {
        projectId,
        title: input.title.trim(),
        content,
        wordCount: Array.from(content.replace(/\s/g, "")).length,
        sortOrder: (last?.sortOrder ?? 0) + 1,
      },
      select: { id: true, projectId: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true },
    });
  }

  async update(ownerId: string, projectId: string, chapterId: string, input: UpdateChapterDto) {
    await this.assertProjectOwner(ownerId, projectId);
    return this.prisma.$transaction(async (tx) => {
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
          ...(input.content !== undefined ? { content: input.content, wordCount: Array.from(nextContent.replace(/\s/g, "")).length } : {}),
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

  async history(ownerId: string, projectId: string, chapterId: string) {
    await this.assertProjectOwner(ownerId, projectId);
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId, projectId }, select: { id: true } });
    if (!chapter) throw new NotFoundException("章节不存在");
    return this.prisma.chapterVersion.findMany({
      where: { chapterId },
      orderBy: { version: "desc" },
      select: { id: true, version: true, title: true, wordCount: true, createdAt: true },
    });
  }
}
