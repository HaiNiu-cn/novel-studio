import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BillingModule } from "../billing/billing.module";
import { ModelsModule } from "../models/models.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AiTasksController } from "./ai-tasks.controller";
import { AiTasksService } from "./ai-tasks.service";

@Module({ imports: [AuthModule, BillingModule, ModelsModule, PrismaModule], controllers: [AiTasksController], providers: [AiTasksService], exports: [AiTasksService] })
export class AiTasksModule {}
