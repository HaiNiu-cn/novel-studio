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
