import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateModelConfigDto } from "./dto/create-model-config.dto";
import { UpdateModelConfigDto } from "./dto/update-model-config.dto";
import { TestModelConnectionDto } from "./dto/test-model-connection.dto";
import { ModelsService } from "./models.service";

@UseGuards(AuthGuard)
@Controller("models")
export class ModelsController {
  constructor(private readonly models: ModelsService) {}
  @Get() list(@Req() req: AuthenticatedRequest) { return this.models.list(req.user.sub); }
  @Post("test-connection") testConnection(@Body() body: TestModelConnectionDto) { return this.models.testConnection(body); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: CreateModelConfigDto) { return this.models.create(req.user.sub, body); }
  @Patch(":id") update(@Req() req: AuthenticatedRequest, @Param("id") id: string, @Body() body: UpdateModelConfigDto) { return this.models.update(req.user.sub, id, body); }
  @Delete(":id") remove(@Req() req: AuthenticatedRequest, @Param("id") id: string) { return this.models.remove(req.user.sub, id); }
}
