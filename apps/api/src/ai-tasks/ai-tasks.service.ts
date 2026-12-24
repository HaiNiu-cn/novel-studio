import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import Redis from "ioredis";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { ModelsService } from "../models/models.service";
import { PlanEntitlementsService } from "../billing/plan-entitlements.service";
import { CreateAiTaskDto } from "./dto/create-ai-task.dto";
import { buildChapterContinuityContext, buildRelevantConsistencyContext, buildProjectStoryContext } from "./story-context";

const AI_TASK_STREAM = "novel-studio:ai-tasks";
const MAX_QUEUED_TASKS = 10_000;
const MAX_RETRIES_PER_TASK = 3;
const ENQUEUE_TASK_SCRIPT = `
local currentLength = redis.call("XLEN", KEYS[1])
if currentLength >= tonumber(ARGV[1]) then
  return false
end
return redis.call("XADD", KEYS[1], "*", "payload", ARGV[2])
`;

@Injectable()
export class AiTasksService implements OnModuleInit, OnModuleDestroy {
  private readonly redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 2 });

  private dispatchTimer?: NodeJS.Timeout;
  private dispatching = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly models: ModelsService,
    private readonly plans: PlanEntitlementsService = new PlanEntitlementsService(),
  ) {}

  onModuleInit() {
    void this.dispatchOutbox();
    this.dispatchTimer = setInterval(() => void this.dispatchOutbox(), 1_000);
    this.dispatchTimer.unref?.();
  }

  async onModuleDestroy() {
    if (this.dispatchTimer) clearInterval(this.dispatchTimer);
    this.redis.disconnect();
  }

  private async dispatchOutbox() {
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      const entries = await this.prisma.aITaskOutbox.findMany({
        where: { deliveredAt: null, nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: { id: true, taskId: true, nextAttemptAt: true, attempts: true },
      });
      for (const entry of entries) {
        const leaseUntil = new Date(Date.now() + 30_000);
        const claimed = await this.prisma.aITaskOutbox.updateMany({
          where: { id: entry.id, deliveredAt: null, nextAttemptAt: entry.nextAttemptAt },
          data: { nextAttemptAt: leaseUntil, attempts: { increment: 1 } },
        });
        if (claimed.count !== 1) continue;
        try {
          const queuedId = await this.redis.eval(ENQUEUE_TASK_SCRIPT, 1, AI_TASK_STREAM, String(MAX_QUEUED_TASKS), JSON.stringify({ taskId: entry.taskId }));
          if (typeof queuedId !== "string") throw new Error("AI task queue is at capacity");
          await this.prisma.aITaskOutbox.updateMany({ where: { id: entry.id, deliveredAt: null, nextAttemptAt: leaseUntil }, data: { deliveredAt: new Date(), lastError: null } });
        } catch (error) {
          const delaySeconds = Math.min(300, 2 ** Math.min(entry.attempts, 8));
          await this.prisma.aITaskOutbox.updateMany({
            where: { id: entry.id, deliveredAt: null, nextAttemptAt: leaseUntil },
            data: { nextAttemptAt: new Date(Date.now() + delaySeconds * 1_000), lastError: error instanceof Error ? error.message.slice(0, 500) : "Queue delivery failed" },
          });
        }
      }
    } catch (error) {
      console.error("AI task outbox dispatch failed", error);
    } finally {
      this.dispatching = false;
    }
  }

  private async lockOwner(tx: Prisma.TransactionClient, ownerId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string; planKey?: string }>>`SELECT "id", "planKey" FROM "User" WHERE "id" = ${ownerId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("用户不存在");
    return rows[0].planKey ?? "free";
  }

  async create(ownerId: string, input: CreateAiTaskDto) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Serialize idempotency checks, quota checks, and task creation for this owner.
      const planKey = await this.lockOwner(tx, ownerId);
      const plan = this.plans.getLimits(planKey);
      if (input.idempotencyKey) {
        const existingTask = await tx.aITask.findFirst({
          where: { ownerId, idempotencyKey: input.idempotencyKey },
          select: { id: true, type: true, status: true, createdAt: true, retryCount: true },
        });
        if (existingTask) return { task: existingTask, deduplicated: true };
      }
      const model = await this.models.getForTask(ownerId, input.modelConfigId);
      if (input.projectId) {
        const project = await tx.project.findFirst({ where: { id: input.projectId, ownerId, status: { not: "DELETED" } }, select: { id: true } });
        if (!project) throw new NotFoundException("作品不存在");
      }
      const activeCount = await tx.aITask.count({ where: { ownerId, status: { in: ["QUEUED", "RUNNING"] } } });
      if (activeCount >= plan.maxActiveTasks) {
        throw new HttpException(`当前套餐同时执行的 AI 任务不能超过 ${plan.maxActiveTasks} 个`, HttpStatus.TOO_MANY_REQUESTS);
      }
      const recentCount = await tx.aITask.count({
        where: { ownerId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
      });
      if (recentCount >= plan.maxTasksPerHour) {
        throw new HttpException(`当前套餐每小时最多提交 ${plan.maxTasksPerHour} 个 AI 任务，请稍后再试`, HttpStatus.TOO_MANY_REQUESTS);
      }
      let storyContext = "";
      let projectChapterContext = "";
      const relevanceQuery = [input.prompt, input.context ?? ""].join("\n").slice(0, 8_000);
      if (input.projectId) {
        const [outlineNodes, storyEntities, timelineEvents, storyMemories, projectChapters] = await Promise.all([
          tx.outlineNode.findMany({
            where: { projectId: input.projectId },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            take: 60,
            select: { id: true, parentId: true, title: true, summary: true, sortOrder: true },
          }),
          tx.storyEntity.findMany({
            where: { projectId: input.projectId },
            orderBy: [{ type: "asc" }, { sortOrder: "asc" }],
            take: 60,
            select: { type: true, name: true, description: true, details: true, sortOrder: true, states: { orderBy: { sortOrder: "asc" }, take: 12, select: { label: true, description: true, sortOrder: true, chapter: { select: { title: true, sortOrder: true } } } } },
          }),
          tx.timelineEvent.findMany({
            where: { projectId: input.projectId },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            take: 60,
            select: { storyDate: true, title: true, summary: true, sortOrder: true },
          }),
          tx.storyMemory.findMany({
            where: { projectId: input.projectId },
            // Fetch a broad recent candidate pool, then rank it against the task query.
            // Keep chapter provenance so generated continuity reports can cite their source.
            orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
            take: 500,
            select: {
              type: true, status: true, title: true, content: true, sortOrder: true, updatedAt: true,
              chapter: { select: { title: true } },
            },
          }),
          tx.chapter.findMany({
            where: { projectId: input.projectId },
            orderBy: { sortOrder: "desc" },
            take: 200,
            select: { id: true, title: true, content: true, sortOrder: true },
          }),
        ]);
        storyContext = buildProjectStoryContext({ outlineNodes, storyEntities, timelineEvents, storyMemories, relevanceQuery });
        projectChapterContext = buildRelevantConsistencyContext(
          projectChapters.filter((chapter) => chapter.id !== input.chapterId),
          relevanceQuery,
        );
      }
      let chapterContext = "";
      if (input.type === "CONSISTENCY_CHECK" && (!input.projectId || !input.chapterId)) {
        throw new BadRequestException("跨章节一致性检查需要指定作品和当前章节");
      }
      if (input.chapterId) {
        if (!input.projectId) throw new NotFoundException("章节不存在");
        const currentChapter = await tx.chapter.findFirst({
          where: { id: input.chapterId, projectId: input.projectId },
          select: { title: true, sortOrder: true },
        });
        if (!currentChapter) throw new NotFoundException("章节不存在");
        if (input.type === "CONSISTENCY_CHECK") {
          chapterContext = projectChapterContext;
        } else {
          const previousChapter = await tx.chapter.findFirst({
            where: { projectId: input.projectId, sortOrder: { lt: currentChapter.sortOrder } },
            orderBy: { sortOrder: "desc" },
            select: { title: true, content: true },
          });
          chapterContext = [buildChapterContinuityContext(currentChapter.title, previousChapter), projectChapterContext].filter(Boolean).join("\n\n");
        }
      }
      const userContext = input.type === "CONSISTENCY_CHECK" ? (input.context ?? "").slice(0, 18_000) : (input.context ?? "");
      const combinedContext = [
        userContext.slice(0, 24_000),
        storyContext.slice(0, 12_000),
        (chapterContext || projectChapterContext).slice(0, 10_000),
      ].filter(Boolean).join("\n\n").slice(0, 46_500);
      const estimatedReservedTokens = Math.ceil((input.prompt.length + combinedContext.length) / 2) + 4_096;
      if (plan.monthlyTokenLimit > 0) {
        const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
        const [usage, reservations] = await Promise.all([
          tx.aITask.aggregate({ where: { ownerId, status: "COMPLETED", completedAt: { gte: monthStart } }, _sum: { totalTokens: true } }),
          tx.aITask.aggregate({ where: { ownerId, reservedAt: { gte: monthStart } }, _sum: { reservedTokens: true } }),
        ]);
        const consumed = (usage._sum.totalTokens ?? 0) + (reservations._sum.reservedTokens ?? 0);
        if (consumed + estimatedReservedTokens > plan.monthlyTokenLimit) {
          throw new HttpException("已达到当前套餐的月度 Token 用量上限", HttpStatus.TOO_MANY_REQUESTS);
        }
      }
      const localExecution = model.provider === "ollama" || model.provider === "vllm";
      if (localExecution) {
        const activeBridges = await tx.bridge.count({ where: { ownerId, revokedAt: null, lastSeenAt: { gte: new Date(Date.now() - 120_000) } } });
        if (!activeBridges) throw new BadRequestException("请先启动已配置的 Local Bridge 客户端，再提交本地模型任务");
      }
      const task = await tx.aITask.create({
        data: { ownerId, projectId: input.projectId, modelConfigId: model.id, type: input.type, idempotencyKey: input.idempotencyKey, inputPricePerMillion: model.inputPricePerMillion, outputPricePerMillion: model.outputPricePerMillion, status: "QUEUED", reservedTokens: estimatedReservedTokens, reservedAt: new Date(), input: { prompt: input.prompt, context: combinedContext } },
        select: { id: true, type: true, status: true, createdAt: true, retryCount: true },
      });
      if (!localExecution) await tx.aITaskOutbox.create({ data: { taskId: task.id } });
      return { task, deduplicated: false, localExecution };
    });
    const { task } = outcome;
    if (outcome.deduplicated) return { ...task, deduplicated: true };
    return { ...task, deduplicated: false, ...(outcome.localExecution ? { localExecution: true } : {}) };
  }
  async claimLocalTask(ownerId: string) {
    const staleBefore = new Date(Date.now() - 15 * 60 * 1000);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const task = await this.prisma.aITask.findFirst({
        where: {
          ownerId,
          modelConfig: { is: { provider: { in: ["ollama", "vllm"] } } },
          OR: [{ status: "QUEUED" }, { status: "RUNNING", startedAt: { lt: staleBefore } }],
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, ownerId: true, modelConfigId: true, type: true, input: true },
      });
      if (!task?.modelConfigId) return null;
      const claimed = await this.prisma.aITask.updateMany({
        where: {
          id: task.id, ownerId,
          modelConfig: { is: { provider: { in: ["ollama", "vllm"] } } },
          OR: [{ status: "QUEUED" }, { status: "RUNNING", startedAt: { lt: staleBefore } }],
        },
        data: { status: "RUNNING", startedAt: new Date(), phase: "Local Bridge 正在执行", error: null },
      });
      if (claimed.count !== 1) continue;
      const input = task.input && typeof task.input === "object" && !Array.isArray(task.input)
        ? task.input as { prompt?: unknown; context?: unknown }
        : {};
      if (typeof input.prompt !== "string" || !input.prompt.trim()) {
        await this.workerUpdate(task.id, "FAILED", undefined, "AI 任务输入无效");
        return null;
      }
      const model = await this.models.getForTask(ownerId, task.modelConfigId);
      return {
        taskId: task.id, type: task.type, prompt: input.prompt,
        context: typeof input.context === "string" ? input.context : "",
        model: { provider: model.provider, baseUrl: model.baseUrl, model: model.model, apiKey: model.apiKey },
      };
    }
    return null;
  }

  async heartbeatLocalTask(ownerId: string, taskId: string) {
    const result = await this.prisma.aITask.updateMany({
      where: {
        id: taskId, ownerId, status: "RUNNING",
        modelConfig: { is: { provider: { in: ["ollama", "vllm"] } } },
      },
      data: { startedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException("本地任务不存在或已结束");
    return { success: true };
  }

  async completeLocalTask(ownerId: string, taskId: string, output: unknown, error?: string) {
    const task = await this.prisma.aITask.findFirst({
      where: {
        id: taskId, ownerId, status: "RUNNING",
        modelConfig: { is: { provider: { in: ["ollama", "vllm"] } } },
      },
      select: { id: true },
    });
    if (!task) throw new NotFoundException("本地任务不存在或已结束");
    if (error) return this.workerUpdate(taskId, "FAILED", undefined, error.slice(0, 1000));
    const serializedOutput = JSON.stringify(output);
    if (!output || typeof output !== "object" || Array.isArray(output) ||
        typeof (output as Record<string, unknown>).text !== "string" ||
        !(output as Record<string, unknown>).text ||
        !serializedOutput || Buffer.byteLength(serializedOutput, "utf8") > 2 * 1024 * 1024) {
      throw new BadRequestException("Local Bridge 返回的生成结果无效");
    }
    return this.workerUpdate(taskId, "COMPLETED", output);
  }

  async getWorkerPayload(id: string) {
    const task = await this.prisma.aITask.findFirst({
      where: { id, status: { in: ["QUEUED", "RUNNING"] } },
      select: { id: true, ownerId: true, modelConfigId: true, type: true, input: true, output: true },
    });
    if (!task) throw new NotFoundException("AI 任务不存在或已不可执行");
    if (task.output !== null) {
      return { taskId: task.id, type: task.type, existingOutput: task.output };
    }
    if (!task.modelConfigId) throw new NotFoundException("AI 任务不存在或已不可执行");
    const input = task.input as { prompt?: unknown; context?: unknown };
    if (typeof input.prompt !== "string" || !input.prompt.trim()) {
      throw new NotFoundException("AI 任务输入不存在");
    }
    const model = await this.models.getForTask(task.ownerId, task.modelConfigId);
    if (model.provider === "ollama" || model.provider === "vllm") {
      throw new BadRequestException("本地模型任务必须由 Local Bridge 执行");
    }
    return {
      taskId: task.id,
      type: task.type,
      prompt: input.prompt,
      context: typeof input.context === "string" ? input.context : "",
      model: { baseUrl: model.baseUrl, model: model.model, apiKey: model.apiKey },
    };
  }

  async getWorkerStatus(id: string) {
    const task = await this.prisma.aITask.findUnique({ where: { id }, select: { status: true, progress: true, phase: true } });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return { status: task.status, progress: task.progress, phase: task.phase };
  }

  async cancel(ownerId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize cancellation with retries and submissions for the same owner.
      await this.lockOwner(tx, ownerId);
      const result = await tx.aITask.updateMany({
        where: { id, ownerId, status: { in: ["QUEUED", "RUNNING"] }, output: { equals: Prisma.DbNull } },
        data: { status: "CANCELLED", phase: "已取消", error: "用户已取消任务", completedAt: new Date(), reservedTokens: 0, reservedAt: null },
      });
      const task = await tx.aITask.findFirst({
        where: { id, ownerId },
        select: { id: true, status: true },
      });
      if (!task) throw new NotFoundException("AI 任务不存在");
      return { id: task.id, status: task.status, cancelled: result.count === 1 };
    });
  }

  async retry(ownerId: string, id: string) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const planKey = await this.lockOwner(tx, ownerId);
      const plan = this.plans.getLimits(planKey);
      const task = await tx.aITask.findFirst({
        where: { id, ownerId },
        select: { id: true, status: true, retryCount: true, input: true, modelConfig: { select: { provider: true } } },
      });
      if (!task) throw new NotFoundException("AI 任务不存在");
      const activeCount = await tx.aITask.count({ where: { ownerId, status: { in: ["QUEUED", "RUNNING"] } } });
      if (activeCount >= plan.maxActiveTasks) {
        throw new HttpException(`当前套餐同时执行的 AI 任务不能超过 ${plan.maxActiveTasks} 个`, HttpStatus.TOO_MANY_REQUESTS);
      }
      const input = task.input && typeof task.input === "object" && !Array.isArray(task.input)
        ? task.input as { prompt?: unknown; context?: unknown }
        : {};
      const estimatedReservedTokens = Math.ceil(
        ((typeof input.prompt === "string" ? input.prompt.length : 0) +
          (typeof input.context === "string" ? input.context.length : 0)) / 2,
      ) + 4_096;
      if (plan.monthlyTokenLimit > 0) {
        const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
        const [usage, reservations] = await Promise.all([
          tx.aITask.aggregate({ where: { ownerId, status: "COMPLETED", completedAt: { gte: monthStart } }, _sum: { totalTokens: true } }),
          tx.aITask.aggregate({ where: { ownerId, reservedAt: { gte: monthStart } }, _sum: { reservedTokens: true } }),
        ]);
        const consumed = (usage._sum.totalTokens ?? 0) + (reservations._sum.reservedTokens ?? 0);
        if (consumed + estimatedReservedTokens > plan.monthlyTokenLimit) {
          throw new HttpException("已达到当前套餐的月度 Token 用量上限", HttpStatus.TOO_MANY_REQUESTS);
        }
      }
      const localExecution = task.modelConfig?.provider === "ollama" || task.modelConfig?.provider === "vllm";
      if (localExecution) {
        const activeBridges = await tx.bridge.count({ where: { ownerId, revokedAt: null, lastSeenAt: { gte: new Date(Date.now() - 120_000) } } });
        if (!activeBridges) throw new BadRequestException("请先启动已配置的 Local Bridge 客户端，再重试本地模型任务");
      }
      const changed = await tx.aITask.updateMany({
        where: { id, ownerId, retryCount: { lt: MAX_RETRIES_PER_TASK }, OR: [{ status: "FAILED" }, { status: "CANCELLED", startedAt: null }] },
        data: {
          status: "QUEUED", progress: 0, phase: "排队中", error: null, startedAt: null, completedAt: null,
          reservedTokens: estimatedReservedTokens, reservedAt: new Date(), retryCount: { increment: 1 },
        },
      });
      if (changed.count === 1 && !localExecution) {
        await tx.aITaskOutbox.upsert({
          where: { taskId: task.id },
          create: { taskId: task.id },
          update: { deliveredAt: null, attempts: 0, nextAttemptAt: new Date(), lastError: null },
        });
      }
      return { task, retried: changed.count === 1, retryLimitReached: task.retryCount >= MAX_RETRIES_PER_TASK };
    });
    const { task } = outcome;
    if (!outcome.retried) return { id: task.id, status: task.status, retried: false, retryLimitReached: outcome.retryLimitReached };
    return { id: task.id, status: "QUEUED", retried: true, retryCount: task.retryCount + 1 };
  }

  async usageSummary(ownerId: string) {
    const [totals, pricedTaskCount] = await Promise.all([
      this.prisma.aITask.aggregate({
        where: { ownerId },
        _count: { _all: true },
        _sum: { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCostUsd: true },
      }),
      this.prisma.aITask.count({ where: { ownerId, estimatedCostUsd: { not: null } } }),
    ]);
    return {
      taskCount: totals._count._all,
      promptTokens: totals._sum.promptTokens ?? 0,
      completionTokens: totals._sum.completionTokens ?? 0,
      totalTokens: totals._sum.totalTokens ?? 0,
      estimatedCostUsd: totals._sum.estimatedCostUsd?.toString() ?? null,
      pricedTaskCount,
    };
  }

  list(ownerId: string) {
    return this.prisma.aITask.findMany({ where: { ownerId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, type: true, status: true, progress: true, phase: true, providerModel: true, promptTokens: true, completionTokens: true, totalTokens: true, latencyMs: true, estimatedCostUsd: true, output: true, error: true, retryCount: true, createdAt: true, startedAt: true, completedAt: true } });
  }

  async get(ownerId: string, id: string) {
    const task = await this.prisma.aITask.findFirst({ where: { id, ownerId }, select: { id: true, type: true, status: true, progress: true, phase: true, providerModel: true, promptTokens: true, completionTokens: true, totalTokens: true, latencyMs: true, inputPricePerMillion: true, outputPricePerMillion: true, estimatedCostUsd: true, input: true, output: true, error: true, retryCount: true, createdAt: true, startedAt: true, completedAt: true } });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return task;
  }

  async workerProgress(id: string, progress: number, phase: string) {
    const result = await this.prisma.aITask.updateMany({
      where: { id, status: "RUNNING", progress: { lte: progress } },
      data: { progress, phase: phase.trim().slice(0, 120) },
    });
    const task = await this.prisma.aITask.findUnique({ where: { id }, select: { status: true, progress: true, phase: true } });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return { ...task, updateApplied: result.count === 1 };
  }
  async workerUpdate(id: string, status: "RUNNING" | "COMPLETED" | "FAILED", output?: unknown, error?: string) {
    const outputRecord = output && typeof output === "object" && !Array.isArray(output) ? output as Record<string, unknown> : {};
    const usage = outputRecord.usage && typeof outputRecord.usage === "object" && !Array.isArray(outputRecord.usage) ? outputRecord.usage as Record<string, unknown> : {};
    const safeInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    const existing = await this.prisma.aITask.findUnique({
      where: { id },
      select: { inputPricePerMillion: true, outputPricePerMillion: true, input: true },
    });
    if (!existing) throw new NotFoundException("AI 任务不存在");
    const inputRecord = existing.input && typeof existing.input === "object" && !Array.isArray(existing.input) ? existing.input as Record<string, unknown> : {};
    const hasPromptContext = typeof inputRecord.prompt === "string" || typeof inputRecord.context === "string";
    const estimatedPromptTokens = hasPromptContext
      ? Math.ceil(((typeof inputRecord.prompt === "string" ? inputRecord.prompt.length : 0) + (typeof inputRecord.context === "string" ? inputRecord.context.length : 0)) / 2)
      : undefined;
    const estimatedCompletionTokens = typeof outputRecord.text === "string" ? Math.ceil(outputRecord.text.length / 2) : undefined;
    const promptTokens = safeInteger(usage.prompt_tokens) ?? estimatedPromptTokens;
    const completionTokens = safeInteger(usage.completion_tokens) ?? estimatedCompletionTokens;
    const totalTokens = safeInteger(usage.total_tokens) ?? (promptTokens !== undefined && completionTokens !== undefined ? promptTokens + completionTokens : undefined);
    const estimatedCostUsd = status === "COMPLETED" &&
      existing.inputPricePerMillion != null && existing.outputPricePerMillion != null &&
      promptTokens !== undefined && completionTokens !== undefined
      ? new Prisma.Decimal(promptTokens).mul(existing.inputPricePerMillion).plus(
          new Prisma.Decimal(completionTokens).mul(existing.outputPricePerMillion),
        ).div(1_000_000).toDecimalPlaces(8)
      : undefined;
    const result = await this.prisma.aITask.updateMany({
      where: { id, status: { in: ["QUEUED", "RUNNING"] } },
      data: {
        status,
        ...(status === "RUNNING" ? { startedAt: new Date() } : status === "COMPLETED" ? { completedAt: new Date(), progress: 100, phase: "已完成" } : { completedAt: new Date(), phase: "生成失败" }),
        ...(status !== "RUNNING" ? { reservedTokens: 0, reservedAt: null } : {}),
        ...(output !== undefined ? {
          output: output as object,
          ...(typeof outputRecord.model === "string" ? { providerModel: outputRecord.model.slice(0, 120) } : {}),
          ...(promptTokens !== undefined ? { promptTokens } : {}),
          ...(completionTokens !== undefined ? { completionTokens } : {}),
          ...(totalTokens !== undefined ? { totalTokens } : {}),
          ...(safeInteger(outputRecord.latencyMs) !== undefined ? { latencyMs: safeInteger(outputRecord.latencyMs) } : {}),
          ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
        } : {}),
        ...(error ? { error: error.slice(0, 2000) } : {}),
      },
    });
    const task = await this.prisma.aITask.findUnique({ where: { id } });
    if (!task) throw new NotFoundException("AI 任务不存在");
    return { status: task.status, transitionApplied: result.count === 1 };
  }
}
