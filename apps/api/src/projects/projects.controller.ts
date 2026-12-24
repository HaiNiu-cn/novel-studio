import { BadRequestException, Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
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

  @Post("import/docx")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  importDocx(@Req() request: AuthenticatedRequest, @UploadedFile() file?: { buffer: Buffer; originalname: string; mimetype: string }) {
    if (!file) throw new BadRequestException("请选择 DOCX 文件");
    return this.projects.importDocx(request.user.sub, file);
  }

  @Get(":projectId/export/docx")
  @Header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
  @Header("Content-Disposition", 'attachment; filename="novel-studio-export.docx"')
  async exportDocx(@Req() request: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return new StreamableFile(await this.projects.exportDocx(request.user.sub, projectId));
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
