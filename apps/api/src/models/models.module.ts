import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { SecurityModule } from "../security/security.module";
import { ModelsController } from "./models.controller";
import { ModelsService } from "./models.service";

@Module({ imports: [AuthModule, PrismaModule, SecurityModule], controllers: [ModelsController], providers: [ModelsService], exports: [ModelsService] })
export class ModelsModule {}
