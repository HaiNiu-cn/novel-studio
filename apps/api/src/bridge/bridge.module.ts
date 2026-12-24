import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AiTasksModule } from "../ai-tasks/ai-tasks.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BridgeGuard } from "./bridge.guard";
import { BridgesController } from "./bridges.controller";
import { BridgeTasksController } from "./bridge-tasks.controller";
import { BridgesService } from "./bridges.service";

@Module({
  imports: [AuthModule, AiTasksModule, PrismaModule],
  controllers: [BridgesController, BridgeTasksController],
  providers: [BridgesService, BridgeGuard],
})
export class BridgeModule {}
