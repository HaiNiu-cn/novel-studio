import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { BillingWebhookController } = require("../dist/billing/billing-webhook.controller.js");
const { UnauthorizedException } = require("@nestjs/common");

const secret = "whsec_test-secret";

function requestFor(body, timestamp = Math.floor(Date.now() / 1000)) {
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return {
    rawBody,
    body,
    headers: { "stripe-signature": `t=${timestamp},v1=${signature}` },
  };
}

test("Stripe webhook validates timestamped HMAC signatures before handling events", async () => {
  const previous = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  let received;
  const controller = new BillingWebhookController({ handleWebhookEvent: async (event) => { received = event; return { received: true }; } });
  const event = { id: "evt_1", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } };
  try {
    assert.deepEqual(await controller.webhook(requestFor(event)), { received: true });
    assert.deepEqual(received, event);
    await assert.rejects(controller.webhook({ ...requestFor(event), headers: { "stripe-signature": "t=1,v1=bad" } }), UnauthorizedException);
  } finally {
    if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous;
  }
});
