import { BadRequestException, Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { AuditLogsService } from "./audit-logs.service";

@UseGuards(AuthGuard)
@Controller("audit-logs")
export class AuditLogsController {
  constructor(private readonly logs: AuditLogsService) {}

  @Get()
  list(
    @Req() request: AuthenticatedRequest,
    @Query("limit") rawLimit?: string,
    @Query("before") rawBefore?: string,
    @Query("action") action?: string,
    @Query("resourceType") resourceType?: string,
  ) {
    const limit = rawLimit === undefined ? 100 : Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException("limit must be an integer between 1 and 100");
    }
    const before = rawBefore ? new Date(rawBefore) : undefined;
    if (rawBefore && (!before || !Number.isFinite(before.getTime()))) {
      throw new BadRequestException("before must be a valid ISO timestamp");
    }
    if (action && action.length > 160) throw new BadRequestException("action is too long");
    if (resourceType && resourceType.length > 80) throw new BadRequestException("resourceType is too long");

    return this.logs.list(request.user.sub, { limit, before, action, resourceType });
  }
}
