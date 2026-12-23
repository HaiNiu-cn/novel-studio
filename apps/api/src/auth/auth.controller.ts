import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "./auth.guard";
import { AuthRateLimitGuard } from "./auth-rate-limit.guard";
import { AuthService } from "./auth.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @UseGuards(AuthRateLimitGuard)
  @Post("register")
  register(@Body() body: RegisterDto) {
    return this.auth.register(body);
  }

  @UseGuards(AuthRateLimitGuard)
  @Post("login")
  login(@Body() body: LoginDto) {
    return this.auth.login(body);
  }

  @UseGuards(AuthGuard)
  @Post("logout")
  logout(@Req() req: AuthenticatedRequest) {
    return this.auth.logout(req.user.sub);
  }
}
