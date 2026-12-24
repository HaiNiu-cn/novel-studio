import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuthGuard, AuthenticatedRequest } from "./auth.guard";
import { AuthRateLimitGuard } from "./auth-rate-limit.guard";
import { AuthService } from "./auth.service";
import { LoginDto } from "./dto/login.dto";
import { RefreshSessionDto } from "./dto/refresh-session.dto";
import { RequestPasswordResetDto } from "./dto/request-password-reset.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { RegisterDto } from "./dto/register.dto";

function sessionMetadata(request: Request) {
  const agent = request.headers["user-agent"];
  return {
    userAgent: Array.isArray(agent) ? agent[0] : agent,
    ipAddress: request.ip,
  };
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @UseGuards(AuthRateLimitGuard)
  @Post("register")
  register(@Req() request: Request, @Body() body: RegisterDto) {
    return this.auth.register(body, sessionMetadata(request));
  }

  @UseGuards(AuthRateLimitGuard)
  @Post("login")
  login(@Req() request: Request, @Body() body: LoginDto) {
    return this.auth.login(body, sessionMetadata(request));
  }

  @UseGuards(AuthRateLimitGuard)
  @Post("password-reset/request")
  requestPasswordReset(@Body() body: RequestPasswordResetDto) {
    return this.auth.requestPasswordReset(body.email);
  }

  @UseGuards(AuthRateLimitGuard)
  @Post("password-reset/confirm")
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.auth.resetPassword(body.token, body.password);
  }

  @UseGuards(AuthRateLimitGuard)
  @Post("refresh")
  refresh(@Req() request: Request, @Body() body: RefreshSessionDto) {
    return this.auth.refresh(body.refreshToken, sessionMetadata(request));
  }

  @UseGuards(AuthGuard)
  @Get("sessions")
  listSessions(@Req() request: AuthenticatedRequest) {
    return this.auth.listSessions(request.user.sub);
  }

  @UseGuards(AuthGuard)
  @Delete("sessions/:sessionId")
  revokeSession(@Req() request: AuthenticatedRequest, @Param("sessionId") sessionId: string) {
    return this.auth.revokeSession(request.user.sub, sessionId);
  }

  @UseGuards(AuthGuard)
  @Post("logout")
  logout(@Req() request: AuthenticatedRequest) {
    return this.auth.logout(request.user.sub);
  }
}
