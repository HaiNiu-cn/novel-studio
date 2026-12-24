import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BillingController } from "./billing.controller";
import { BillingWebhookController } from "./billing-webhook.controller";
import { BillingService } from "./billing.service";
import { PlanEntitlementsService } from "./plan-entitlements.service";

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [BillingController, BillingWebhookController],
  providers: [BillingService, PlanEntitlementsService],
  exports: [PlanEntitlementsService],
})
export class BillingModule {}
