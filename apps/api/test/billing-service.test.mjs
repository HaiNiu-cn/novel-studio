import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { BillingService } = require("../dist/billing/billing.service.js");

function createWebhookLedger() {
  const rows = new Map();
  return {
    create: async ({ data }) => {
      if (rows.has(data.eventId)) throw Object.assign(new Error("duplicate event"), { code: "P2002" });
      const row = { ...data };
      rows.set(data.eventId, row);
      return row;
    },
    updateMany: async ({ where, data }) => {
      const row = rows.get(where.eventId);
      const reclaimBefore = where.OR[1].processingAt.lt;
      if (!row || row.processedAt || (row.processingAt && row.processingAt >= reclaimBefore)) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
    findUnique: async ({ where }) => rows.get(where.eventId) ?? null,
    update: async ({ where, data }) => {
      const row = rows.get(where.eventId);
      Object.assign(row, data);
      return row;
    },
  };
}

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
    stripeWebhookEvent: createWebhookLedger(),
    subscription: {
      findUnique: async () => null,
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
    id: "evt_subscription_updated_1",
    created: 1_800_000_000,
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
    stripeWebhookEvent: createWebhookLedger(),
    subscription: { findUnique: async () => null, findFirst: async () => null, upsert: async () => ({}) },
    user: { update: async (args) => { userUpdate = args; return {}; } },
  }, { listPlans: () => [{ key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 }] });
  await service.handleWebhookEvent({
    id: "evt_subscription_deleted_1",
    created: 1_800_000_010,
    type: "customer.subscription.deleted",
    data: { object: { id: "sub_1", customer: "cus_1", status: "canceled", metadata: { userId: "user-1" } } },
  });
  assert.deepEqual(userUpdate, { where: { id: "user-1" }, data: { planKey: "free" } });
});


test("Stripe webhook event IDs are processed only once", async () => {
  const service = new BillingService({ stripeWebhookEvent: createWebhookLedger() }, { listPlans: () => [] });
  const event = {
    id: "evt_duplicate_delivery",
    created: 1_800_000_100,
    type: "customer.updated",
    data: { object: { id: "cus_1" } },
  };
  assert.deepEqual(await service.handleWebhookEvent(event), { received: true });
  assert.deepEqual(await service.handleWebhookEvent(event), { received: true, duplicate: true });
});

test("older Stripe subscription events cannot overwrite newer provider state", async () => {
  const created = 1_800_000_200;
  let upsertCalls = 0;
  let userUpdateCalls = 0;
  const service = new BillingService({
    stripeWebhookEvent: createWebhookLedger(),
    subscription: {
      findUnique: async () => ({ userId: "user-1", providerUpdatedAt: new Date((created + 60) * 1000) }),
      upsert: async () => { upsertCalls += 1; },
    },
    user: { update: async () => { userUpdateCalls += 1; } },
  }, { listPlans: () => [] });
  const result = await service.handleWebhookEvent({
    id: "evt_old_subscription_update",
    created,
    type: "customer.subscription.updated",
    data: { object: { id: "sub_1", customer: "cus_1", status: "active", metadata: { userId: "user-1" } } },
  });
  assert.deepEqual(result, { received: true, ignored: true, stale: true });
  assert.equal(upsertCalls, 0);
  assert.equal(userUpdateCalls, 0);
});


test("successful invoice events recover past-due subscriptions", async () => {
  const created = 1_800_000_300;
  let subscriptionUpdate;
  let userUpdate;
  const service = new BillingService({
    stripeWebhookEvent: createWebhookLedger(),
    subscription: {
      findUnique: async () => ({
        userId: "user-1", planKey: "creator", status: "past_due",
        providerUpdatedAt: new Date((created - 60) * 1000),
      }),
      updateMany: async (args) => { subscriptionUpdate = args; return { count: 1 }; },
    },
    user: { update: async (args) => { userUpdate = args; } },
  }, { listPlans: () => [] });
  await service.handleWebhookEvent({
    id: "evt_invoice_paid_recovery",
    created,
    type: "invoice.payment_succeeded",
    data: { object: { id: "in_1", subscription: "sub_1" } },
  });
  assert.equal(subscriptionUpdate.data.status, "active");
  assert.deepEqual(userUpdate, { where: { id: "user-1" }, data: { planKey: "creator" } });
});


test("checkout completion cannot downgrade a newer active subscription to incomplete", async () => {
  const created = 1_800_000_500;
  let upsert;
  let userUpdates = 0;
  const service = new BillingService({
    stripeWebhookEvent: createWebhookLedger(),
    subscription: {
      findUnique: async () => ({
        status: "active", planKey: "creator", providerSubscriptionId: "sub_1",
        providerUpdatedAt: new Date((created - 60) * 1000),
      }),
      upsert: async (args) => { upsert = args; return {}; },
    },
    user: { update: async () => { userUpdates += 1; } },
  }, {
    listPlans: () => [
      { key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 },
      { key: "creator", name: "Creator", stripePriceId: "price_creator", maxActiveTasks: 6, maxTasksPerHour: 100, monthlyTokenLimit: 2_000_000 },
    ],
  });

  await service.handleWebhookEvent({
    id: "evt_checkout_after_subscription_update",
    created,
    type: "checkout.session.completed",
    data: { object: {
      metadata: { userId: "user-1", planKey: "creator" },
      customer: "cus_1", subscription: "sub_1",
    } },
  });

  assert.equal(upsert.update.status, "active");
  assert.equal(upsert.update.planKey, "creator");
  assert.equal(upsert.update.providerUpdatedAt.getTime(), created * 1000);
  assert.equal(userUpdates, 0);
});

test("stale checkout completion cannot replace a newer subscription", async () => {
  const created = 1_800_000_600;
  let upserts = 0;
  const service = new BillingService({
    stripeWebhookEvent: createWebhookLedger(),
    subscription: {
      findUnique: async () => ({
        status: "canceled", planKey: "free", providerSubscriptionId: "sub_new",
        providerUpdatedAt: new Date((created + 60) * 1000),
      }),
      upsert: async () => { upserts += 1; },
    },
  }, { listPlans: () => [{ key: "free", name: "Free", maxActiveTasks: 3, maxTasksPerHour: 30, monthlyTokenLimit: 0 }] });

  const result = await service.handleWebhookEvent({
    id: "evt_stale_checkout",
    created,
    type: "checkout.session.completed",
    data: { object: {
      metadata: { userId: "user-1", planKey: "creator" },
      customer: "cus_old", subscription: "sub_old",
    } },
  });

  assert.deepEqual(result, { received: true, ignored: true, stale: true });
  assert.equal(upserts, 0);
});
