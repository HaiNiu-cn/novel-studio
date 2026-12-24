import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateProjectDto } from "./dto/create-project.dto";
import { UpdateProjectDto } from "./dto/update-project.dto";
import { ProjectsService } from "./projects.service";

@UseGuards(AuthGuard)
@Controller("projects")
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.projects.list(request.user.sub);
  }

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateProjectDto) {
    return this.projects.create(request.user.sub, body);
  }

  @Post(":projectId/duplicate")
  duplicate(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.projects.duplicate(request.user.sub, projectId);
  }

  @Post("archive/import")
  restoreArchive(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.projects.restoreArchive(request.user.sub, body);
  }

  @Get(":projectId/archive")
  @Header("Content-Type", "application/json; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="novel-studio-project.json"')
  exportArchive(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.projects.exportArchive(request.user.sub, projectId);
  }

  @Get(":projectId/export")
  @Header("Content-Type", "text/markdown; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="novel-studio-export.md"')
  exportMarkdown(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.projects.exportMarkdown(request.user.sub, projectId);
  }

  @Get(":projectId")
  get(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.projects.get(request.user.sub, projectId);
  }

  @Patch(":projectId")
  update(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: UpdateProjectDto) {
    return this.projects.update(request.user.sub, projectId, body);
  }

  @Delete(":projectId")
  remove(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.projects.remove(request.user.sub, projectId);
  }
}
