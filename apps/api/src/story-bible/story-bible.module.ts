import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StoryBibleController } from "./story-bible.controller";
import { StoryBibleService } from "./story-bible.service";

@Module({
  imports: [AuthModule],
  controllers: [StoryBibleController],
  providers: [StoryBibleService],
})
export class StoryBibleModule {}
