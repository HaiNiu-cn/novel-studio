import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateTimelineEventDto, ReorderTimelineEventDto, UpdateTimelineEventDto } from "./dto/timeline.dto";
import { TimelineService } from "./timeline.service";

@UseGuards(AuthGuard)
@Controller("projects/:projectId/timeline")
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string) {
    return this.timeline.list(req.user.sub, projectId);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Body() body: CreateTimelineEventDto) {
    return this.timeline.create(req.user.sub, projectId, body);
  }

  @Patch(":eventId")
  update(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("eventId") eventId: string, @Body() body: UpdateTimelineEventDto) {
    return this.timeline.update(req.user.sub, projectId, eventId, body);
  }

  @Post(":eventId/reorder")
  reorder(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("eventId") eventId: string, @Body() body: ReorderTimelineEventDto) {
    return this.timeline.reorder(req.user.sub, projectId, eventId, body.direction);
  }

  @Delete(":eventId")
  delete(@Req() req: AuthenticatedRequest, @Param("projectId") projectId: string, @Param("eventId") eventId: string) {
    return this.timeline.delete(req.user.sub, projectId, eventId);
  }
}
