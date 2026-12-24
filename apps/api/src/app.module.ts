import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { BridgeModule } from "./bridge/bridge.module";
import { BillingModule } from "./billing/billing.module";
import { AuditModule } from "./audit/audit.module";
import { AiTasksModule } from "./ai-tasks/ai-tasks.module";
import { ChaptersModule } from "./chapters/chapters.module";
import { HealthController } from "./health.controller";
import { ModelsModule } from "./models/models.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ProjectsModule } from "./projects/projects.module";
import { StoryBibleModule } from "./story-bible/story-bible.module";
import { TimelineModule } from "./timeline/timeline.module";

@Module({
  imports: [PrismaModule, AuthModule, ProjectsModule, ChaptersModule, ModelsModule, AiTasksModule, StoryBibleModule, TimelineModule, AuditModule, BridgeModule, BillingModule],
  controllers: [HealthController],
})
export class AppModule {}
