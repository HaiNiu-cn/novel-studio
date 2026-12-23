import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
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
