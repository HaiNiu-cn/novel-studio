import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { BillingService } = require("../dist/billing/billing.service.js");

test("billing usage separates consumed tokens from active reservations", async () => {
  const calls = [];
  const service = new BillingService({
    user: { findUnique: async () => ({ planKey: "free" }) },
    aITask: {
      aggregate: async (args) => {
        calls.push(args.where);
        return { _sum: args.where.reservedAt ? { reservedTokens: 40 } : { totalTokens: 120 } };
      },
      count: async () => 4,
    },
    subscription: { findUnique: async () => null },
  }, {
    getLimits: () => ({ key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 500 }),
  });
  const usage = await service.usage("user-1");
  assert.equal(usage.usedTokens, 120);
  assert.equal(usage.reservedTokens, 40);
  assert.equal(usage.remainingTokens, 340);
  assert.equal(usage.taskCount, 4);
  assert.equal(calls[0].completedAt.gte instanceof Date, true);
  assert.equal(calls[0].status, "COMPLETED");
  assert.equal(calls[1].reservedAt.gte instanceof Date, true);
});

test("active Stripe subscription events update the plan using configured price IDs", async () => {
  let subscriptionData;
  let userUpdate;
  const service = new BillingService({
    subscription: {
      findFirst: async () => null,
      upsert: async (args) => { subscriptionData = args; return {}; },
    },
    user: { update: async (args) => { userUpdate = args; return {}; } },
  }, {
    listPlans: () => [
      { key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 },
      { key: "creator", name: "Creator", stripePriceId: "price_creator", maxActiveTasks: 6, maxTasksPerHour: 100, monthlyTokenLimit: 2_000_000 },
    ],
  });
  await service.handleWebhookEvent({
    type: "customer.subscription.updated",
    data: { object: {
      id: "sub_1", customer: "cus_1", status: "active", metadata: { userId: "user-1" },
      items: { data: [{ price: { id: "price_creator" } }] },
      current_period_start: 1_800_000_000, current_period_end: 1_802_592_000, cancel_at_period_end: false,
    } },
  });
  assert.equal(subscriptionData.create.planKey, "creator");
  assert.equal(subscriptionData.create.providerCustomerId, "cus_1");
  assert.deepEqual(userUpdate, { where: { id: "user-1" }, data: { planKey: "creator" } });
});

test("deleted Stripe subscriptions downgrade the account to free", async () => {
  let userUpdate;
  const service = new BillingService({
    subscription: { findFirst: async () => null, upsert: async () => ({}) },
    user: { update: async (args) => { userUpdate = args; return {}; } },
  }, { listPlans: () => [{ key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 }] });
  await service.handleWebhookEvent({
    type: "customer.subscription.deleted",
    data: { object: { id: "sub_1", customer: "cus_1", status: "canceled", metadata: { userId: "user-1" } } },
  });
  assert.deepEqual(userUpdate, { where: { id: "user-1" }, data: { planKey: "free" } });
});
