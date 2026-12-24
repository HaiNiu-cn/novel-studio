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
    const eventId = typeof event.id === "string" ? event.id : "";
    const type = typeof event.type === "string" ? event.type : "";
    if (!eventId || eventId.length > 255 || !type) {
      throw new BadRequestException("Stripe event ID or type is missing");
    }

    const eventCreatedAt = Number.isSafeInteger(event.created) && event.created > 0
      ? new Date(event.created * 1000)
      : null;
    const now = new Date();

    try {
      await this.prisma.stripeWebhookEvent.create({
        data: {
          eventId,
          eventType: type,
          stripeCreatedAt: eventCreatedAt,
          processingAt: now,
          attempts: 1,
        },
      });
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error;
      const reclaimBefore = new Date(Date.now() - 5 * 60_000);
      const claim = await this.prisma.stripeWebhookEvent.updateMany({
        where: {
          eventId,
          processedAt: null,
          OR: [{ processingAt: null }, { processingAt: { lt: reclaimBefore } }],
        },
        data: { processingAt: now, attempts: { increment: 1 }, lastError: null },
      });
      if (claim.count === 0) {
        const existing = await this.prisma.stripeWebhookEvent.findUnique({
          where: { eventId },
          select: { processedAt: true },
        });
        if (existing?.processedAt) return { received: true, duplicate: true };
        throw new ServiceUnavailableException("Stripe webhook event is already being processed");
      }
    }

    try {
      const outcome = await this.processWebhookEvent(event, eventCreatedAt);
      await this.prisma.stripeWebhookEvent.update({
        where: { eventId },
        data: { processedAt: new Date(), processingAt: null, lastError: null },
      });
      return { received: true, ...(outcome ?? {}) };
    } catch (error) {
      await this.prisma.stripeWebhookEvent.update({
        where: { eventId },
        data: { processingAt: null, lastError: "Processing failed; awaiting Stripe retry" },
      }).catch(() => undefined);
      throw error;
    }
  }

  private async processWebhookEvent(
    event: Record<string, any>,
    eventCreatedAt: Date | null,
  ): Promise<Record<string, boolean>> {
    const type = event.type as string;
    const object = event.data?.object;
    if (!object) return { ignored: true };

    const isStale = (existing?: { providerUpdatedAt?: Date | null } | null) =>
      Boolean(eventCreatedAt && existing?.providerUpdatedAt &&
        eventCreatedAt.getTime() < existing.providerUpdatedAt.getTime());

    if (type === "checkout.session.completed") {
      const userId = typeof object.metadata?.userId === "string" ? object.metadata.userId : object.client_reference_id;
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const subscriptionId = typeof object.subscription === "string" ? object.subscription : null;
      if (typeof userId === "string" && customerId && subscriptionId) {
        const existing = await this.prisma.subscription.findUnique({
          where: { userId },
          select: { status: true, planKey: true, providerSubscriptionId: true, providerUpdatedAt: true },
        });
        if (isStale(existing)) return { ignored: true, stale: true };
        const sameSubscription = existing?.providerSubscriptionId === subscriptionId;
        const replaceable = !existing || ["canceled", "inactive", "unpaid", "incomplete_expired"].includes(existing.status);
        if (replaceable || sameSubscription) {
          const requestedPlan = object.metadata?.planKey;
          const plan = this.plans.listPlans().find((item) => item.key === requestedPlan);
          // checkout.session.completed confirms checkout, not the subscription's
          // authoritative lifecycle state. Never downgrade a newer active/past-due
          // subscription update back to "incomplete" when events arrive out of order.
          const preserveProviderState = Boolean(sameSubscription && existing &&
            !["inactive", "incomplete", "incomplete_expired"].includes(existing.status));
          const planKey = preserveProviderState ? existing!.planKey : plan?.key ?? "free";
          const status = preserveProviderState ? existing!.status : "incomplete";
          const providerUpdatedAt = eventCreatedAt ?? existing?.providerUpdatedAt ?? null;
          await this.prisma.subscription.upsert({
            where: { userId },
            create: {
              userId, provider: "stripe", providerCustomerId: customerId,
              providerSubscriptionId: subscriptionId, planKey,
              status, providerUpdatedAt,
            },
            update: {
              providerCustomerId: customerId, providerSubscriptionId: subscriptionId,
              planKey, status, providerUpdatedAt,
            },
          });
        }
      }
    } else if (
      type === "customer.subscription.created" ||
      type === "customer.subscription.updated" ||
      type === "customer.subscription.deleted"
    ) {
      const customerId = typeof object.customer === "string" ? object.customer : null;
      const subscriptionId = typeof object.id === "string" ? object.id : null;
      if (!subscriptionId) return { ignored: true };
      const existingBySubscription = await this.prisma.subscription.findUnique({
        where: { providerSubscriptionId: subscriptionId },
        select: { userId: true, providerUpdatedAt: true },
      });
      if (isStale(existingBySubscription)) return { ignored: true, stale: true };

      const priceId = object.items?.data?.[0]?.price?.id;
      const mappedPlan = this.plans.listPlans().find((plan) => plan.stripePriceId && plan.stripePriceId === priceId);
      let userId = typeof object.metadata?.userId === "string"
        ? object.metadata.userId
        : existingBySubscription?.userId ?? null;
      if (!userId && customerId) {
        const existing = await this.prisma.subscription.findFirst({
          where: { providerCustomerId: customerId },
          select: { userId: true },
        });
        userId = existing?.userId ?? null;
      }
      if (!userId) return { ignored: true };

      const deleted = type === "customer.subscription.deleted";
      const planKey = deleted ? "free" : mappedPlan?.key ?? "free";
      const status = typeof object.status === "string" ? object.status : deleted ? "canceled" : "inactive";
      const toDate = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
      await this.prisma.subscription.upsert({
        where: { userId },
        create: {
          userId, provider: "stripe", providerCustomerId: customerId,
          providerSubscriptionId: subscriptionId, priceId: typeof priceId === "string" ? priceId : null,
          planKey, status, currentPeriodStart: toDate(object.current_period_start),
          currentPeriodEnd: toDate(object.current_period_end), cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
          providerUpdatedAt: eventCreatedAt,
        },
        update: {
          providerCustomerId: customerId, providerSubscriptionId: subscriptionId,
          priceId: typeof priceId === "string" ? priceId : null, planKey, status,
          currentPeriodStart: toDate(object.current_period_start), currentPeriodEnd: toDate(object.current_period_end),
          cancelAtPeriodEnd: Boolean(object.cancel_at_period_end), providerUpdatedAt: eventCreatedAt,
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
        const existing = await this.prisma.subscription.findUnique({
          where: { providerSubscriptionId: subscriptionId },
          select: { providerUpdatedAt: true },
        });
        if (isStale(existing)) return { ignored: true, stale: true };
        await this.prisma.subscription.updateMany({
          where: { providerSubscriptionId: subscriptionId },
          data: { status: "past_due", ...(eventCreatedAt ? { providerUpdatedAt: eventCreatedAt } : {}) },
        });
      }
    } else if (type === "invoice.payment_succeeded" || type === "invoice.paid") {
      const subscriptionId = typeof object.subscription === "string" ? object.subscription : null;
      if (subscriptionId) {
        const existing = await this.prisma.subscription.findUnique({
          where: { providerSubscriptionId: subscriptionId },
          select: { userId: true, planKey: true, status: true, providerUpdatedAt: true },
        });
        if (!existing || ["canceled", "unpaid", "incomplete_expired"].includes(existing.status)) return { ignored: true };
        if (isStale(existing)) return { ignored: true, stale: true };
        await this.prisma.subscription.updateMany({
          where: { providerSubscriptionId: subscriptionId },
          data: { status: "active", ...(eventCreatedAt ? { providerUpdatedAt: eventCreatedAt } : {}) },
        });
        await this.prisma.user.update({ where: { id: existing.userId }, data: { planKey: existing.planKey } });
      }
    }

    return {};
  }
}
