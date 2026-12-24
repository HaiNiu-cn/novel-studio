import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateTimelineEventDto, UpdateTimelineEventDto } from "./dto/timeline.dto";

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  private async lockProject(tx: Prisma.TransactionClient, ownerId: string, projectId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Project" WHERE "id" = ${projectId} AND "ownerId" = ${ownerId} AND "status" <> 'DELETED' FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("作品不存在");
  }

  list(ownerId: string, projectId: string) {
    return this.prisma.timelineEvent.findMany({
      where: { projectId, project: { ownerId, status: { not: "DELETED" } } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async create(ownerId: string, projectId: string, input: CreateTimelineEventDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const last = await tx.timelineEvent.findFirst({
        where: { projectId },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      return tx.timelineEvent.create({
        data: {
          projectId,
          title: input.title.trim(),
          storyDate: input.storyDate?.trim() ?? "",
          summary: input.summary?.trim() ?? "",
          sortOrder: (last?.sortOrder ?? -1) + 1,
        },
      });
    });
  }

  async update(ownerId: string, projectId: string, eventId: string, input: UpdateTimelineEventDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.timelineEvent.findFirst({ where: { id: eventId, projectId } });
      if (!current) throw new NotFoundException("时间线事件不存在");
      return tx.timelineEvent.update({
        where: { id: eventId },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          ...(input.storyDate !== undefined ? { storyDate: input.storyDate.trim() } : {}),
          ...(input.summary !== undefined ? { summary: input.summary.trim() } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
    });
  }

  async reorder(ownerId: string, projectId: string, eventId: string, direction: "UP" | "DOWN") {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const current = await tx.timelineEvent.findFirst({ where: { id: eventId, projectId } });
      if (!current) throw new NotFoundException("时间线事件不存在");
      const siblings = await tx.timelineEvent.findMany({
        where: { projectId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });
      const index = siblings.findIndex((item) => item.id === eventId);
      const neighbor = siblings[index + (direction === "UP" ? -1 : 1)];
      if (!neighbor) return { moved: false, id: eventId, sortOrder: current.sortOrder };
      const temporaryOrder = siblings.reduce((maximum, item) => Math.max(maximum, item.sortOrder), 0) + 1;
      await tx.timelineEvent.update({ where: { id: current.id }, data: { sortOrder: temporaryOrder } });
      await tx.timelineEvent.update({ where: { id: neighbor.id }, data: { sortOrder: current.sortOrder } });
      const moved = await tx.timelineEvent.update({ where: { id: current.id }, data: { sortOrder: neighbor.sortOrder } });
      return { moved: true, id: moved.id, sortOrder: moved.sortOrder };
    });
  }
  async delete(ownerId: string, projectId: string, eventId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, ownerId, projectId);
      const result = await tx.timelineEvent.deleteMany({ where: { id: eventId, projectId } });
      if (!result.count) throw new NotFoundException("时间线事件不存在");
      return { success: true };
    });
  }
}
