# Billing and plans

Novel Studio keeps plan entitlements separate from payment-provider pricing. No currency amounts are hard-coded in the application; Stripe Price IDs and quota values are deployment configuration.

## Configure Stripe

1. Create recurring Creator and/or Studio prices in Stripe.
2. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the corresponding `STRIPE_*_PRICE_ID` values.
3. Configure the matching `PLAN_*` quotas in the deployment environment. A paid plan is not advertised until its price ID and all three quota values are present.
4. Set `APP_PUBLIC_URL` to the public HTTPS origin.
5. Register `POST https://YOUR_HOST/api/billing/webhook` as a Stripe webhook endpoint.

Subscribe to these events:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`

The webhook verifies the timestamped Stripe HMAC signature against the raw request body. Keep the webhook secret private. Do not disable signature verification.

## Entitlement settings

- `PLAN_FREE_MAX_ACTIVE_TASKS` is fixed at the existing free limit of 3.
- Free hourly task limit remains 30 per hour.
- `PLAN_FREE_MONTHLY_TOKEN_LIMIT` is optional; `0` or unset preserves the existing no-monthly-token-cap behavior.
- Creator and Studio require `PLAN_<PLAN>_MAX_ACTIVE_TASKS`, `PLAN_<PLAN>_MAX_TASKS_PER_HOUR`, and `PLAN_<PLAN>_MONTHLY_TOKEN_LIMIT`.
- Monthly token reservations are made before dispatch and released when tasks complete, fail, or are cancelled. Actual provider usage is preferred; missing provider telemetry falls back to a conservative character-based estimate.

## Operational notes

- Stripe Checkout and Billing Portal are hosted by Stripe. Novel Studio does not collect or store card numbers.
- A successful redirect from Checkout does not activate a plan; the signed subscription webhook is authoritative.
- `past_due` subscriptions retain their current entitlement during the payment-recovery window; cancellation or an unpaid terminal state returns the account to Free.
- The usage page reports completed tokens separately from tokens reserved by active tasks.
- Configure Stripe test-mode keys and webhook forwarding in staging before enabling live prices.
