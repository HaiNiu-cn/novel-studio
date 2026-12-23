import { Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import Redis from "ioredis";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { ModelsService } from "../models/models.service";
import { CreateAiTaskDto } from "./dto/create-ai-task.dto";

@Injectable()
export class AiTasksService {
  private readonly redis: Redis;
  constructor(private readonly prisma: PrismaService, private readonly models: ModelsService) {
    this.redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 2, lazyConnect: true });
    void this.redis.connect().catch(() => undefined);
  }

  async create(ownerId: string, input: CreateAiTaskDto) {
    if (input.projectId) {
      const project = await this.prisma.project.findFirst({ where: { id: input.projectId, ownerId, status: { not: "DELETED" } }, select: { id: true } });
      if (!project) throw new NotFoundException("作品不存在");
    }
    const model = await this.models.getForTask(ownerId, input.modelConfigId);
    const task = await this.prisma.aITask.create({
      data: { ownerId, projectId: input.projectId, modelConfigId: model.id, type: input.type, status: "QUEUED", input: { prompt: input.prompt, context: input.context ?? "" } },
      select: { id: true, type: true, status: true, createdAt: true },
    });
    try {
      await this.redis.xadd("novel-studio:ai-tasks", "*", "payload", JSON.stringify({
        taskId: task.id, type: input.type, prompt: input.prompt, context: input.context ?? "",
        model: { baseUrl: model.baseUrl, model: model.model, apiKey: model.apiKey },
      }));
    } catch {
      await this.prisma.aITask.update({ where: { id: task.id }, data: { status: "FAILED", error: "任务队列暂不可用", completedAt: new Date() } });
      throw new ServiceUnavailableException("AI 任务队列暂不可用，请稍后重试");
    }
    return task;
  }

  list(ownerId: string) {
    return this.prisma.aITask.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, type: true, status: true, output: true, error: true, createdAt: true, startedAt: true, completedAt: true },
    });
  }

  async get(ownerId: string, id: string) {
    const task = await this.prisma.aITask.findFirst({
      where: { id, ownerId },
      select: { id: true, type: true, status: true, input: true, output: true, error: true, createdAt: true, startedAt: true, completedAt: true },
    });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return task;
  }

  async workerUpdate(id: string, status: "RUNNING" | "COMPLETED" | "FAILED", output?: unknown, error?: string) {
    const task = await this.prisma.aITask.findUnique({ where: { id }, select: { id: true } });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return this.prisma.aITask.update({
      where: { id },
      data: {
        status,
        ...(status === "RUNNING" ? { startedAt: new Date() } : { completedAt: new Date() }),
        ...(output !== undefined ? { output: output as object } : {}),
        ...(error ? { error: error.slice(0, 2000) } : {}),
      },
    });
  }
}
