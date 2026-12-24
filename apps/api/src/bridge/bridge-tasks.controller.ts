import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { BridgeGuard } from "./bridge.guard";
import { BridgesService } from "./bridges.service";
import { AiTasksService } from "../ai-tasks/ai-tasks.service";
import type { Request } from "express";

type BridgeRequest = Request & { bridge: { id: string; ownerId: string } };

@UseGuards(BridgeGuard)
@Controller("internal/local-bridge")
export class BridgeTasksController {
  constructor(private readonly tasks: AiTasksService) {}

  @Post("tasks/claim")
  claim(@Req() request: BridgeRequest) {
    return this.tasks.claimLocalTask(request.bridge.ownerId);
  }

  @Post("tasks/:taskId/complete")
  complete(@Req() request: BridgeRequest, @Body() body: { output?: unknown; error?: string }) {
    return this.tasks.completeLocalTask(request.bridge.ownerId, (request.params as Record<string, string>).taskId, body.output, body.error);
  }
}
