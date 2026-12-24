import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { AuditLogsService } from "./audit-logs.service";

@UseGuards(AuthGuard)
@Controller("audit-logs")
export class AuditLogsController {
  constructor(private readonly logs: AuditLogsService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.logs.list(request.user.sub);
  }
}
