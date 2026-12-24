import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PlanEntitlementsService } from "./plan-entitlements.service";

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService, private readonly plans: PlanEntitlementsService) {}

  async usage(ownerId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: ownerId }, select: { planKey: true } });
    if (!user) throw new BadRequestException("账户不存在");
    const plan = this.plans.getLimits(user.planKey);
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [usage, reservations, taskCount, subscription] = await Promise.all([
      this.prisma.aITask.aggregate({
        where: { ownerId, status: "COMPLETED", completedAt: { gte: monthStart } },
        _sum: { totalTokens: true },
      }),
      this.prisma.aITask.aggregate({
        where: { ownerId, reservedAt: { gte: monthStart } },
        _sum: { reservedTokens: true },
      }),
      this.prisma.aITask.count({ where: { ownerId, createdAt: { gte: monthStart } } }),
      this.prisma.subscription.findUnique({ where: { userId: ownerId } }),
    ]);
    const usedTokens = usage._sum.totalTokens ?? 0;
    const reservedTokens = reservations._sum.reservedTokens ?? 0;
    return {
      plan,
      periodStart: monthStart,
      taskCount,
      usedTokens,
      reservedTokens,
      monthlyTokenLimit: plan.monthlyTokenLimit,
      remainingTokens: plan.monthlyTokenLimit > 0 ? Math.max(0, plan.monthlyTokenLimit - usedTokens - reservedTokens) : null,
      subscription: subscription ? {
        status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      } : null,
    };
  }

  listPlans() {
    return this.plans.listPlans().map(({ stripePriceId, ...plan }) => ({
      ...plan, availableForPurchase: Boolean(stripePriceId),
    }));
  }

  async createCheckout(ownerId: string, planKey: string) {
    const plan = this.plans.listPlans().find((item) => item.key === planKey && item.key !== "free");
    if (!plan?.stripePriceId) throw new BadRequestException("该套餐尚未开放购买");
    const secret = process.env.STRIPE_SECRET_KEY;
    const publicUrl = process.env.APP_PUBLIC_URL;
    if (!secret || !publicUrl) throw new ServiceUnavailableException("Stripe 计费尚未配置");
    const user = await this.prisma.user.findUnique({ where: { id: ownerId }, select: { email: true } });
    if (!user) throw new BadRequestException("账户不存在");
    const currentSubscription = await this.prisma.subscription.findUnique({ where: { userId: ownerId } });
    if (currentSubscription && ["active", "trialing", "past_due", "incomplete"].includes(currentSubscription.status)) {
      throw new BadRequestException("当前账户已有订阅，请通过订阅管理调整套餐");
    }
    const params = new URLSearchParams({
      mode: "subscription",
      success_url: new URL("/settings/billing?checkout=success", publicUrl).toString(),
      cancel_url: new URL("/settings/billing?checkout=cancelled", publicUrl).toString(),
      client_reference_id: ownerId,
      customer_email: user.email,
      "line_items[0][price]": plan.stripePriceId,
      "line_items[0][quantity]": "1",
      "metadata[userId]": ownerId,
      "metadata[planKey]": plan.key,
      "subscription_data[metadata][userId]": ownerId,
      "subscription_data[metadata][planKey]": plan.key,
    });
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
      signal: AbortSignal.timeout(12_000),
    });
    const data = await response.json();
    if (!response.ok || typeof data.url !== "string") {
      throw new ServiceUnavailableException("暂时无法创建支付会话");
    }
    return { url: data.url };
  }

  async createPortal(ownerId: string) {
    const secret = process.env.STRIPE_SECRET_KEY;
    const publicUrl = process.env.APP_PUBLIC_URL;
    if (!secret || !publicUrl) throw new ServiceUnavailableException("Stripe 计费尚未配置");
    const subscription = await this.prisma.subscription.findUnique({ where: { userId: ownerId } });
    if (!subscription?.providerCustomerId) throw new BadRequestException("当前账户没有可管理的订阅");
    const params = new URLSearchParams({
      customer: subscription.providerCustomerId,
      return_url: new URL("/settings/billing", publicUrl).toString(),
    });
    const response = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
      signal: AbortSignal.timeout(12_000),
    });
    const data = await response.json();
    if (!response.ok || typeof data.url !== "string") throw new ServiceUnavailableException("暂时无法打开订阅管理");
    return { url: data.url };
  }

  async handleWebhookEvent(event: Record<string, any>) {
    const type = event.type;
    const object = event.data?.object;
    if (!object || typeof type !== "string") return { received: true };
    if (type === "checkout.session.completed") {
      const userId = typeof object.metadata?.userId === "string" ? object.metadata.userId : object.client_reference_id;
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const subscriptionId = typeof object.subscription === "string" ? object.subscription : null;
      if (typeof userId === "string" && customerId && subscriptionId) {
        const existing = await this.prisma.subscription.findUnique({ where: { userId }, select: { id: true } });
        if (!existing) {
          const requestedPlan = object.metadata?.planKey;
          const plan = this.plans.listPlans().find((item) => item.key === requestedPlan);
          await this.prisma.subscription.create({
            data: { userId, provider: "stripe", providerCustomerId: customerId, providerSubscriptionId: subscriptionId, planKey: plan?.key ?? "free", status: "incomplete" },
          });
        }
      }
    } else if (type === "customer.subscription.created" || type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const subscriptionId = typeof object.id === "string" ? object.id : null;
      const priceId = object.items?.data?.[0]?.price?.id;
      const mappedPlan = this.plans.listPlans().find((plan) => plan.stripePriceId && plan.stripePriceId === priceId);
      let userId = typeof object.metadata?.userId === "string" ? object.metadata.userId : null;
      if (!userId && customerId) {
        const existing = await this.prisma.subscription.findFirst({ where: { providerCustomerId: customerId }, select: { userId: true, planKey: true } });
        userId = existing?.userId ?? null;
      }
      if (!userId || !subscriptionId) return { received: true, ignored: true };
      const deleted = type === "customer.subscription.deleted";
      const planKey = deleted ? "free" : mappedPlan?.key ?? "free";
      const status = typeof object.status === "string" ? object.status : deleted ? "canceled" : "inactive";
      const toDate = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
      await this.prisma.subscription.upsert({
        where: { userId },
        create: {
          userId, provider: "stripe", providerCustomerId: customerId,
          providerSubscriptionId: subscriptionId, priceId: typeof priceId === "string" ? priceId : null,
          planKey, status, currentPeriodStart: toDate(object.current_period_start),
          currentPeriodEnd: toDate(object.current_period_end), cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        },
        update: {
          providerCustomerId: customerId, providerSubscriptionId: subscriptionId,
          priceId: typeof priceId === "string" ? priceId : null, planKey, status,
          currentPeriodStart: toDate(object.current_period_start), currentPeriodEnd: toDate(object.current_period_end),
          cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        },
      });
      if (deleted || status === "canceled" || status === "unpaid" || status === "incomplete_expired") {
        await this.prisma.user.update({ where: { id: userId }, data: { planKey: "free" } });
      } else if (status === "active" || status === "trialing") {
        await this.prisma.user.update({ where: { id: userId }, data: { planKey } });
      }
    } else if (type === "invoice.payment_failed") {
      const subscriptionId = typeof object.subscription === "string" ? object.subscription : null;
      if (subscriptionId) {
        await this.prisma.subscription.updateMany({ where: { providerSubscriptionId: subscriptionId }, data: { status: "past_due" } });
      }
    }
    return { received: true };
  }
}
