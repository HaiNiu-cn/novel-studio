import { Body, Controller, Get, Headers, Param, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { AiTasksService } from "./ai-tasks.service";
import { CreateAiTaskDto } from "./dto/create-ai-task.dto";
import { UpdateTaskProgressDto } from "./dto/update-task-progress.dto";

@Controller()
export class AiTasksController {
  constructor(private readonly tasks: AiTasksService) {}

  private assertWorkerSecret(supplied?: string) {
    const expected = process.env.AI_WORKER_SHARED_SECRET ?? "";
    if (!expected || !supplied) throw new UnauthorizedException();
    const a = Buffer.from(supplied), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
  }

  @UseGuards(AuthGuard)
  @Post("ai-tasks")
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateAiTaskDto) { return this.tasks.create(req.user.sub, body); }

  @UseGuards(AuthGuard)
  @Get("ai-tasks")
  list(@Req() req: AuthenticatedRequest) { return this.tasks.list(req.user.sub); }

  @UseGuards(AuthGuard)
  @Get("ai-tasks/usage")
  usageSummary(@Req() req: AuthenticatedRequest) { return this.tasks.usageSummary(req.user.sub); }

  @UseGuards(AuthGuard)
  @Get("ai-tasks/:id")
  get(@Req() req: AuthenticatedRequest, @Param("id") id: string) { return this.tasks.get(req.user.sub, id); }

  @UseGuards(AuthGuard)
  @Post("ai-tasks/:id/retry")
  retry(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.tasks.retry(req.user.sub, id);
  }

  @UseGuards(AuthGuard)
  @Post("ai-tasks/:id/cancel")
  cancel(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.tasks.cancel(req.user.sub, id);
  }

  @Get("internal/ai-tasks/:id/payload")
  workerPayload(@Param("id") id: string, @Headers("x-worker-secret") supplied?: string) {
    this.assertWorkerSecret(supplied);
    return this.tasks.getWorkerPayload(id);
  }

  @Get("internal/ai-tasks/:id/status")
  workerStatus(@Param("id") id: string, @Headers("x-worker-secret") supplied?: string) {
    this.assertWorkerSecret(supplied);
    return this.tasks.getWorkerStatus(id);
  }

  @Post("internal/ai-tasks/:id/progress")
  workerProgress(@Param("id") id: string, @Headers("x-worker-secret") supplied: string | undefined, @Body() body: UpdateTaskProgressDto) {
    this.assertWorkerSecret(supplied);
    return this.tasks.workerProgress(id, body.progress, body.phase);
  }
  @Post("internal/ai-tasks/:id/status")
  async workerUpdate(@Param("id") id: string, @Headers("x-worker-secret") supplied?: string, @Body() body?: { status?: "RUNNING" | "COMPLETED" | "FAILED"; output?: unknown; error?: string }) {
    this.assertWorkerSecret(supplied);
    if (!body?.status || !["RUNNING", "COMPLETED", "FAILED"].includes(body.status)) throw new UnauthorizedException("Invalid worker status");
    return this.tasks.workerUpdate(id, body.status, body.output, body.error);
  }
}
