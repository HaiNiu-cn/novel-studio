import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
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

  async restoreArchive(ownerId: string, archive: unknown) {
    const isRecord = (value: unknown): value is Record<string, any> =>
      typeof value === "object" && value !== null && !Array.isArray(value);
    if (!isRecord(archive) || archive.format !== "novel-studio-project-archive" || archive.schemaVersion !== 1 ||
        !isRecord(archive.project)) {
      throw new BadRequestException("备份格式不受支持");
    }
    const source = archive.project;
    const arrays = ["chapters", "outlineNodes", "storyEntities", "timelineEvents", "storyMemories"];
    if (typeof source.title !== "string" || !source.title.trim() || source.title.length > 120 ||
        arrays.some((key) => source[key] !== undefined && !Array.isArray(source[key])) ||
        (source.chapters?.length ?? 0) > 2000 || (source.outlineNodes?.length ?? 0) > 10000 ||
        (source.storyEntities?.length ?? 0) > 5000 || (source.timelineEvents?.length ?? 0) > 10000 ||
        (source.storyMemories?.length ?? 0) > 20000) {
      throw new BadRequestException("备份数据无效或超出导入限制");
    }
    const chapters = source.chapters ?? [];
    const outlineNodes = source.outlineNodes ?? [];
    const entities = source.storyEntities ?? [];
    const timelineEvents = source.timelineEvents ?? [];
    const memories = source.storyMemories ?? [];
    const title = source.title.trim();
    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          ownerId,
          title: title.length > 110 ? title.slice(0, 110) + "（导入）" : title + "（导入）",
          description: typeof source.description === "string" ? source.description : null,
          genre: typeof source.genre === "string" ? source.genre : null,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      const chapterIds = new Map<string, string>();
      for (const chapter of chapters) {
        if (!isRecord(chapter) || typeof chapter.title !== "string" || typeof chapter.id !== "string") {
          throw new BadRequestException("章节备份数据无效");
        }
        const created = await tx.chapter.create({
          data: {
            projectId: project.id,
            title: chapter.title,
            content: typeof chapter.content === "string" ? chapter.content : "",
            sortOrder: Number.isInteger(chapter.sortOrder) ? chapter.sortOrder : 0,
            status: chapter.status ?? "DRAFT",
            version: Number.isInteger(chapter.version) && chapter.version > 0 ? chapter.version : 1,
            wordCount: Number.isInteger(chapter.wordCount) && chapter.wordCount >= 0 ? chapter.wordCount : 0,
            versions: {
              create: (Array.isArray(chapter.versions) ? chapter.versions : []).map((version: any) => ({
                version: version.version,
                title: version.title,
                content: version.content,
                wordCount: version.wordCount ?? 0,
              })),
            },
          },
          select: { id: true },
        });
        chapterIds.set(chapter.id, created.id);
      }
      const entityIds = new Map<string, string>();
      for (const entity of entities) {
        if (!isRecord(entity) || typeof entity.name !== "string") {
          throw new BadRequestException("故事实体备份数据无效");
        }
        const created = await tx.storyEntity.create({
          data: {
            projectId: project.id,
            type: entity.type,
            name: entity.name,
            description: entity.description ?? "",
            details: entity.details ?? "",
            sortOrder: entity.sortOrder ?? 0,
            states: { create: (Array.isArray(entity.states) ? entity.states : []).map((state: any) => ({
              label: state.label,
              description: state.description ?? "",
              sortOrder: state.sortOrder ?? 0,
              chapterId: typeof state.chapterId === "string" ? chapterIds.get(state.chapterId) ?? null : null,
            })) },
          },
          select: { id: true },
        });
        if (typeof entity.id === "string") entityIds.set(entity.id, created.id);
      }
      if (timelineEvents.length) {
        await tx.timelineEvent.createMany({ data: timelineEvents.map((event: any) => ({
          projectId: project.id,
          storyDate: event.storyDate ?? "",
          title: event.title,
          summary: event.summary ?? "",
          sortOrder: event.sortOrder ?? 0,
        })) });
      }
      if (memories.length) {
        await tx.storyMemory.createMany({ data: memories.map((memory: any) => ({
          projectId: project.id,
          chapterId: typeof memory.chapterId === "string" ? chapterIds.get(memory.chapterId) ?? null : null,
          type: memory.type,
          status: memory.status ?? "ACTIVE",
          title: memory.title,
          content: memory.content ?? "",
          sortOrder: memory.sortOrder ?? 0,
        })) });
      }
      const nodeIds = new Map<string, string>();
      const pending = [...outlineNodes].filter((node: any) => isRecord(node) && typeof node.id === "string");
      while (pending.length) {
        let progressed = false;
        for (let index = pending.length - 1; index >= 0; index--) {
          const node = pending[index];
          const parentExists = typeof node.parentId !== "string" || node.parentId === node.id ||
            !pending.some((candidate: any) => candidate.id === node.parentId) || nodeIds.has(node.parentId);
          if (!parentExists) continue;
          const created = await tx.outlineNode.create({
            data: {
              projectId: project.id,
              parentId: typeof node.parentId === "string" && node.parentId !== node.id ? nodeIds.get(node.parentId) ?? null : null,
              title: typeof node.title === "string" ? node.title : "未命名大纲节点",
              summary: typeof node.summary === "string" ? node.summary : "",
              sortOrder: Number.isInteger(node.sortOrder) ? node.sortOrder : 0,
            },
            select: { id: true },
          });
          nodeIds.set(node.id, created.id);
          pending.splice(index, 1);
          progressed = true;
        }
        if (!progressed) {
          const node = pending.pop();
          const created = await tx.outlineNode.create({
            data: { projectId: project.id, parentId: null, title: typeof node.title === "string" ? node.title : "未命名大纲节点",
              summary: typeof node.summary === "string" ? node.summary : "", sortOrder: Number.isInteger(node.sortOrder) ? node.sortOrder : 0 },
            select: { id: true },
          });
          nodeIds.set(node.id, created.id);
        }
      }
      return tx.project.findUnique({ where: { id: project.id }, select: projectSummary });
    });
  }

  private async callDocumentWorker(path: string, init: RequestInit): Promise<Response> {
    const baseUrl = (process.env.AI_WORKER_URL ?? "http://localhost:8000").replace(/\/$/, "");
    const secret = process.env.AI_WORKER_SHARED_SECRET;
    if (!secret) throw new BadRequestException("文档服务尚未配置");
    const headers = new Headers(init.headers);
    headers.set("x-worker-secret", secret);
    return fetch(`${baseUrl}/documents/${path}`, { ...init, headers, signal: AbortSignal.timeout(60_000) });
  }

  async importDocx(ownerId: string, file: { buffer: Buffer; originalname: string; mimetype: string }) {
    if (!file.originalname.toLowerCase().endsWith(".docx") || file.buffer.length > 10 * 1024 * 1024) {
      throw new BadRequestException("仅支持不超过 10 MB 的 DOCX 文件");
    }
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);
    const response = await this.callDocumentWorker("docx/import", { method: "POST", body: form });
    if (!response.ok) throw new BadRequestException("DOCX 文件解析失败");
    const parsed = await response.json() as { title?: unknown; chapters?: unknown };
    const importedTitle = parsed.title;
    const importedChapters = parsed.chapters;
    if (typeof importedTitle !== "string" || !Array.isArray(importedChapters) || importedChapters.length > 2000) {
      throw new BadRequestException("DOCX 解析结果无效");
    }
    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: { ownerId, title: importedTitle.slice(0, 120) || "导入的 Word 文档", status: "ACTIVE" },
        select: { id: true },
      });
      for (const [index, raw] of importedChapters.entries()) {
        if (typeof raw !== "object" || raw === null || Array.isArray(raw) || typeof (raw as any).title !== "string" || typeof (raw as any).content !== "string") {
          throw new BadRequestException("DOCX 章节数据无效");
        }
        await tx.chapter.create({
          data: { projectId: project.id, title: (raw as any).title.slice(0, 160), content: (raw as any).content,
            sortOrder: index, wordCount: Array.from((raw as any).content.replace(/\\s/g, "")).length },
        });
      }
      return tx.project.findUnique({ where: { id: project.id }, select: projectSummary });
    });
  }

  async exportDocx(ownerId: string, projectId: string): Promise<Buffer> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId, status: { not: "DELETED" } },
      select: { title: true, description: true, genre: true,
        chapters: { orderBy: { sortOrder: "asc" }, select: { title: true, content: true, sortOrder: true } } },
    });
    if (!project) throw new NotFoundException("作品不存在");
    const response = await this.callDocumentWorker("docx/export", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(project),
    });
    if (!response.ok) throw new BadRequestException("DOCX 导出失败");
    return Buffer.from(await response.arrayBuffer());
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
