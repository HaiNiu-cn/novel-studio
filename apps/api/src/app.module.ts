import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { AiTasksModule } from "./ai-tasks/ai-tasks.module";
import { ChaptersModule } from "./chapters/chapters.module";
import { HealthController } from "./health.controller";
import { ModelsModule } from "./models/models.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ProjectsModule } from "./projects/projects.module";

@Module({
  imports: [PrismaModule, AuthModule, ProjectsModule, ChaptersModule, ModelsModule, AiTasksModule],
  controllers: [HealthController],
})
export class AppModule {}
