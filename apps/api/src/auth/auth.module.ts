import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PrismaModule } from "../prisma/prisma.module";
import { SecurityModule } from "../security/security.module";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthRateLimitGuard } from "./auth-rate-limit.guard";
import { AuthService } from "./auth.service";

@Module({
  imports: [
    PrismaModule,
    SecurityModule,
    JwtModule.register({
      // Production startup validates this value before Nest creates the application.
      secret: process.env.JWT_ACCESS_SECRET ?? "development-only-change-this-secret",
      signOptions: { expiresIn: "15m" },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, AuthRateLimitGuard],
  exports: [AuthGuard, JwtModule],
})
export class AuthModule {}
