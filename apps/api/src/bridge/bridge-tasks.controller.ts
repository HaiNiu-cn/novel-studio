import { Body, Controller, Param, Post, Req, UseGuards } from "@nestjs/common";
import { BridgeGuard } from "./bridge.guard";
import { BridgesService } from "./bridges.service";
import { AiTasksService } from "../ai-tasks/ai-tasks.service";
import { CompleteBridgeTaskDto } from "./dto/complete-bridge-task.dto";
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

  @Post("tasks/:taskId/heartbeat")
  heartbeat(@Req() request: BridgeRequest, @Param("taskId") taskId: string) {
    return this.tasks.heartbeatLocalTask(request.bridge.ownerId, taskId);
  }

  @Post("tasks/:taskId/complete")
  complete(@Req() request: BridgeRequest, @Param("taskId") taskId: string, @Body() body: CompleteBridgeTaskDto) {
    return this.tasks.completeLocalTask(request.bridge.ownerId, taskId, body.output, body.error);
  }
}
