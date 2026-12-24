import { Controller, HttpCode, HttpStatus, Post, Req, UnauthorizedException, ServiceUnavailableException } from "@nestjs/common";
import type { Request } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { BillingService } from "./billing.service";

type RawBodyRequest = Request & { rawBody?: Buffer };

@Controller("billing")
export class BillingWebhookController {
  constructor(private readonly billing: BillingService) {}

  @Post("webhook")
  @HttpCode(HttpStatus.OK)
  async webhook(@Req() request: RawBodyRequest) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException("Stripe webhook 尚未配置");
    if (!request.rawBody?.length) throw new UnauthorizedException("缺少 Stripe 原始请求体");
    const signature = request.headers["stripe-signature"];
    if (typeof signature !== "string") throw new UnauthorizedException("Stripe 签名缺失");
    const parts = signature.split(",").map((part) => part.split("=", 2));
    const timestamp = parts.find(([key]) => key === "t")?.[1];
    const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
    const timestampNumber = Number(timestamp);
    if (!timestamp || !Number.isSafeInteger(timestampNumber) ||
        Math.abs(Date.now() / 1000 - timestampNumber) > 300 || !signatures.length) {
      throw new UnauthorizedException("Stripe 签名已过期或格式无效");
    }
    const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(request.rawBody).digest("hex");
    const valid = signatures.some((value) => {
      const left = Buffer.from(value, "hex");
      const right = Buffer.from(expected, "hex");
      return left.length === right.length && timingSafeEqual(left, right);
    });
    if (!valid) throw new UnauthorizedException("Stripe 签名验证失败");
    return this.billing.handleWebhookEvent(request.body as Record<string, any>);
  }
}
