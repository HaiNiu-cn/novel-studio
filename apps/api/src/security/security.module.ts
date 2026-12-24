import { Module } from "@nestjs/common";
import { SecretService } from "./secret.service";
import { SecurityAlertService } from "./security-alert.service";

@Module({
  providers: [SecretService, SecurityAlertService],
  exports: [SecretService, SecurityAlertService],
})
export class SecurityModule {}
