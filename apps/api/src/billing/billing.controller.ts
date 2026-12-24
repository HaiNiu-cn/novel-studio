import { Body, Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { BillingService } from "./billing.service";
import { CreateCheckoutDto } from "./dto/create-checkout.dto";

@UseGuards(AuthGuard)
@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("plans")
  plans() {
    return this.billing.listPlans();
  }

  @Get("usage")
  usage(@Req() request: AuthenticatedRequest) {
    return this.billing.usage(request.user.sub);
  }

  @Post("checkout")
  checkout(@Req() request: AuthenticatedRequest, @Body() body: CreateCheckoutDto) {
    return this.billing.createCheckout(request.user.sub, body.planKey);
  }

  @Post("portal")
  portal(@Req() request: AuthenticatedRequest) {
    return this.billing.createPortal(request.user.sub);
  }
}
