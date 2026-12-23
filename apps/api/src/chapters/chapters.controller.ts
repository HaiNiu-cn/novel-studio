import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { ChaptersService } from "./chapters.service";
import { CreateChapterDto } from "./dto/create-chapter.dto";
import { UpdateChapterDto } from "./dto/update-chapter.dto";

@UseGuards(AuthGuard)
@Controller("projects/:projectId/chapters")
export class ChaptersController {
  constructor(private readonly chapters: ChaptersService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.chapters.list(request.user.sub, projectId);
  }

  @Post()
  create(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: CreateChapterDto) {
    return this.chapters.create(request.user.sub, projectId, body);
  }

  @Get(":chapterId")
  get(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("chapterId") chapterId: string) {
    return this.chapters.get(request.user.sub, projectId, chapterId);
  }

  @Patch(":chapterId")
  update(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("chapterId") chapterId: string, @Body() body: UpdateChapterDto) {
    return this.chapters.update(request.user.sub, projectId, chapterId, body);
  }

  @Get(":chapterId/versions")
  history(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("chapterId") chapterId: string) {
    return this.chapters.history(request.user.sub, projectId, chapterId);
  }
}
