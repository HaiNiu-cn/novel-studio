import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ChaptersController } from "./chapters.controller";
import { ChaptersService } from "./chapters.service";

@Module({
  imports: [AuthModule],
  controllers: [ChaptersController],
  providers: [ChaptersService],
})
export class ChaptersModule {}
