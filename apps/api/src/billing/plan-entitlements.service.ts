import { Injectable } from "@nestjs/common";

export type PlanKey = "free" | "creator" | "studio";
export type PlanLimits = {
  key: PlanKey;
  name: string;
  maxActiveTasks: number;
  maxTasksPerHour: number;
  monthlyTokenLimit: number;
  stripePriceId?: string;
};

function positiveInteger(name: string): number | null {
  const value = process.env[name];
  if (!value) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

@Injectable()
export class PlanEntitlementsService {
  private paidPlan(key: "creator" | "studio", name: string): PlanLimits | null {
    const prefix = key.toUpperCase();
    const stripePriceId = process.env[`STRIPE_${prefix}_PRICE_ID`]?.trim();
    const maxActiveTasks = positiveInteger(`PLAN_${prefix}_MAX_ACTIVE_TASKS`);
    const maxTasksPerHour = positiveInteger(`PLAN_${prefix}_MAX_TASKS_PER_HOUR`);
    const monthlyTokenLimit = positiveInteger(`PLAN_${prefix}_MONTHLY_TOKEN_LIMIT`);
    if (!stripePriceId || !process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET || !maxActiveTasks || !maxTasksPerHour || !monthlyTokenLimit) return null;
    return { key, name, stripePriceId, maxActiveTasks, maxTasksPerHour, monthlyTokenLimit };
  }

  listPlans(): PlanLimits[] {
    const plans: PlanLimits[] = [{
      key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30,
      monthlyTokenLimit: positiveInteger("PLAN_FREE_MONTHLY_TOKEN_LIMIT") ?? 0,
    }];
    const creator = this.paidPlan("creator", "Creator");
    const studio = this.paidPlan("studio", "Studio");
    if (creator) plans.push(creator);
    if (studio) plans.push(studio);
    return plans;
  }

  getLimits(planKey: string | null | undefined): PlanLimits {
    return this.listPlans().find((plan) => plan.key === planKey) ?? this.listPlans()[0];
  }
}
