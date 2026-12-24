import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { PlanEntitlementsService } = require("../dist/billing/plan-entitlements.service.js");

const keys = [
  "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_CREATOR_PRICE_ID", "PLAN_CREATOR_MAX_ACTIVE_TASKS",
  "PLAN_CREATOR_MAX_TASKS_PER_HOUR", "PLAN_CREATOR_MONTHLY_TOKEN_LIMIT",
];
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

test("paid plans appear only when Stripe price and every quota are configured", () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_example";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_example";
  process.env.STRIPE_CREATOR_PRICE_ID = "price_creator";
  process.env.PLAN_CREATOR_MAX_ACTIVE_TASKS = "6";
  process.env.PLAN_CREATOR_MAX_TASKS_PER_HOUR = "100";
  process.env.PLAN_CREATOR_MONTHLY_TOKEN_LIMIT = "2000000";
  const service = new PlanEntitlementsService();
  const creator = service.getLimits("creator");
  assert.equal(creator.maxActiveTasks, 6);
  assert.equal(creator.maxTasksPerHour, 100);
  assert.equal(creator.monthlyTokenLimit, 2_000_000);
  delete process.env.PLAN_CREATOR_MONTHLY_TOKEN_LIMIT;
  assert.equal(service.listPlans().some((plan) => plan.key === "creator"), false);
});

test("unknown plan keys safely fall back to current free entitlements", () => {
  const service = new PlanEntitlementsService();
  const free = service.getLimits("unexpected-plan");
  assert.equal(free.key, "free");
  assert.equal(free.maxActiveTasks, 3);
  assert.equal(free.maxTasksPerHour, 30);
});

test.after(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});
