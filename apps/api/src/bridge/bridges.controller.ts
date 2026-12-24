import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { BridgesService } from "./bridges.service";
import { CreateBridgeDto } from "./dto/create-bridge.dto";

@UseGuards(AuthGuard)
@Controller("bridges")
export class BridgesController {
  constructor(private readonly bridges: BridgesService) {}

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateBridgeDto) {
    return this.bridges.create(request.user.sub, typeof body.name === "string" ? body.name : "我的本地 Bridge");
  }

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.bridges.list(request.user.sub);
  }

  @Delete(":id")
  revoke(@Req() request: AuthenticatedRequest, @Param("id") id: string) {
    return this.bridges.revoke(request.user.sub, id);
  }
}
