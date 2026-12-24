import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { renderProjectMarkdown } from "./markdown-export";
import { CreateProjectDto } from "./dto/create-project.dto";
import { UpdateProjectDto } from "./dto/update-project.dto";

const projectSummary = {
  id: true,
  title: true,
  description: true,
  genre: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { chapters: true } },
} as const;

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  list(ownerId: string) {
    return this.prisma.project.findMany({
      where: { ownerId, status: { not: "DELETED" } },
      orderBy: { updatedAt: "desc" },
      select: projectSummary,
    });
  }

  async get(ownerId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      select: { ...projectSummary, chapters: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true, sortOrder: true, status: true, wordCount: true, version: true, updatedAt: true } } },
    });
    if (!project) throw new NotFoundException("作品不存在");
    return project;
  }

  async exportArchive(ownerId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      select: {
        title: true, description: true, genre: true, status: true, createdAt: true, updatedAt: true,
        chapters: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true, title: true, content: true, sortOrder: true, status: true, version: true, wordCount: true, createdAt: true, updatedAt: true,
            versions: { orderBy: { version: "asc" }, select: { version: true, title: true, content: true, wordCount: true, createdAt: true } },
          },
        },
        outlineNodes: { orderBy: { sortOrder: "asc" }, select: { id: true, parentId: true, title: true, summary: true, sortOrder: true, createdAt: true, updatedAt: true } },
        storyEntities: {
          orderBy: [{ type: "asc" }, { sortOrder: "asc" }],
          select: {
            type: true, name: true, description: true, details: true, sortOrder: true,
            states: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { chapterId: true, label: true, description: true, sortOrder: true, createdAt: true } },
          },
        },
        timelineEvents: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { storyDate: true, title: true, summary: true, sortOrder: true, createdAt: true } },
        storyMemories: { orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }], select: { chapterId: true, type: true, status: true, title: true, content: true, sortOrder: true, createdAt: true } },
      },
    });
    if (!project) throw new NotFoundException("作品不存在");
    return { format: "novel-studio-project-archive", schemaVersion: 1, exportedAt: new Date().toISOString(), project };
  }

  async exportMarkdown(ownerId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      select: {
        title: true,
        description: true,
        genre: true,
        createdAt: true,
        chapters: {
          orderBy: { sortOrder: "asc" },
          select: { title: true, content: true, wordCount: true, sortOrder: true },
        },
        outlineNodes: {
          orderBy: { sortOrder: "asc" },
          select: { id: true, parentId: true, title: true, summary: true, sortOrder: true },
        },
        storyEntities: {
          orderBy: [{ type: "asc" }, { sortOrder: "asc" }],
          select: { type: true, name: true, description: true, details: true, sortOrder: true, states: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { label: true, description: true, sortOrder: true } } },
        },
        timelineEvents: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: { storyDate: true, title: true, summary: true, sortOrder: true },
        },
        storyMemories: {
          orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
          select: { type: true, status: true, title: true, content: true, sortOrder: true, chapterId: true },
        },
      },
    });
    if (!project) throw new NotFoundException("作品不存在");
    return renderProjectMarkdown(project);
  }

  create(ownerId: string, input: CreateProjectDto) {
    return this.prisma.project.create({
      data: {
        ownerId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        genre: input.genre?.trim() || null,
      },
      select: projectSummary,
    });
  }

  async duplicate(ownerId: string, projectId: string) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize against project updates/deletion and ensure the source still belongs to this user.
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Project"
        WHERE "id" = ${projectId}
          AND "ownerId" = ${ownerId}
          AND "status" <> 'DELETED'
        FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException("作品不存在");

      const source = await tx.project.findFirst({
        where: { id: projectId, ownerId, status: { not: "DELETED" } },
        select: {
          title: true,
          description: true,
          genre: true,
          chapters: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, title: true, content: true, sortOrder: true, wordCount: true, status: true },
          },
          outlineNodes: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, parentId: true, title: true, summary: true, sortOrder: true },
          },
          storyEntities: {
            orderBy: [{ type: "asc" }, { sortOrder: "asc" }],
            select: { type: true, name: true, description: true, details: true, sortOrder: true, states: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { label: true, description: true, sortOrder: true } } },
          },
          timelineEvents: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            select: { storyDate: true, title: true, summary: true, sortOrder: true },
          },
          storyMemories: {
            orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
            select: { type: true, status: true, title: true, content: true, sortOrder: true, chapterId: true },
          },
        },
      });
      if (!source) throw new NotFoundException("作品不存在");

      const copyTitle = `${Array.from(source.title).slice(0, 114).join("")}（副本）`;
      const duplicated = await tx.project.create({
        data: {
          ownerId,
          title: copyTitle,
          description: source.description,
          genre: source.genre,
          status: "ACTIVE",
          chapters: {
            create: source.chapters.map((chapter) => ({
              title: chapter.title,
              content: chapter.content,
              sortOrder: chapter.sortOrder,
              wordCount: chapter.wordCount,
              status: chapter.status,
            })),
          },
        },
        select: { ...projectSummary, chapters: { select: { id: true, sortOrder: true } } },
      });

      for (const entity of source.storyEntities) {
        await tx.storyEntity.create({
          data: {
            projectId: duplicated.id,
            type: entity.type,
            name: entity.name,
            description: entity.description,
            details: entity.details,
            sortOrder: entity.sortOrder,
            states: { create: entity.states.map((state) => ({ label: state.label, description: state.description, sortOrder: state.sortOrder })) },
          },
        });
      }

      if (source.storyMemories.length) {
        const sourceChapterOrder = new Map(source.chapters.map((chapter) => [chapter.id, chapter.sortOrder]));
        const duplicatedChapterIds = new Map(duplicated.chapters.map((chapter) => [chapter.sortOrder, chapter.id]));
        await tx.storyMemory.createMany({
          data: source.storyMemories.map((memory) => ({
            projectId: duplicated.id,
            type: memory.type,
            status: memory.status,
            title: memory.title,
            content: memory.content,
            sortOrder: memory.sortOrder,
            chapterId: memory.chapterId ? duplicatedChapterIds.get(sourceChapterOrder.get(memory.chapterId) ?? -1) ?? null : null,
          })),
        });
      }
      const visitedOutlineNodeIds = new Set<string>();
      const outlineNodeIds = new Set(source.outlineNodes.map((node) => node.id));
      const createOutlineBranch = async (
        node: (typeof source.outlineNodes)[number],
        parentId: string | null,
      ): Promise<void> => {
        if (visitedOutlineNodeIds.has(node.id)) return;
        visitedOutlineNodeIds.add(node.id);
        const created = await tx.outlineNode.create({
          data: {
            projectId: duplicated.id,
            parentId,
            title: node.title,
            summary: node.summary,
            sortOrder: node.sortOrder,
          },
          select: { id: true },
        });
        const children = source.outlineNodes
          .filter((candidate) => candidate.parentId === node.id)
          .sort((left, right) => left.sortOrder - right.sortOrder);
        for (const child of children) await createOutlineBranch(child, created.id);
      };

      // Treat orphaned and self-referencing nodes as roots. Then make a second
      // pass for cyclic components that cannot be reached from a valid root.
      const roots = source.outlineNodes
        .filter((node) => node.parentId === null || node.parentId === node.id || !outlineNodeIds.has(node.parentId))
        .sort((left, right) => left.sortOrder - right.sortOrder);
      for (const root of roots) await createOutlineBranch(root, null);
      for (const node of source.outlineNodes) {
        if (!visitedOutlineNodeIds.has(node.id)) await createOutlineBranch(node, null);
      }

      if (source.timelineEvents.length) {
        await tx.timelineEvent.createMany({
          data: source.timelineEvents.map((event) => ({
            projectId: duplicated.id,
            storyDate: event.storyDate,
            title: event.title,
            summary: event.summary,
            sortOrder: event.sortOrder,
          })),
        });
      }

      return duplicated;
    });
  }

  async update(ownerId: string, projectId: string, input: UpdateProjectDto) {
    const result = await this.prisma.project.updateMany({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.genre !== undefined ? { genre: input.genre?.trim() || null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
    if (result.count === 0) throw new NotFoundException("作品不存在");
    return this.get(ownerId, projectId);
  }

  async remove(ownerId: string, projectId: string) {
    const result = await this.prisma.project.updateMany({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      data: { status: "DELETED" },
    });
    if (result.count === 0) throw new NotFoundException("作品不存在");
    return { success: true };
  }
}
