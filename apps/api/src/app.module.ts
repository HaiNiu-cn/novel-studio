import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { ChaptersModule } from "./chapters/chapters.module";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { ProjectsModule } from "./projects/projects.module";

@Module({
  imports: [PrismaModule, AuthModule, ProjectsModule, ChaptersModule],
  controllers: [HealthController],
})
export class AppModule {}
