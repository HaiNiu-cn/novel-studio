# Production deployment

The production Compose stack runs PostgreSQL, Redis, the NestJS API, the Python AI worker, and the Next.js web app. PostgreSQL and Redis are private to the Compose network. The web container publishes only to host loopback so a TLS reverse proxy can be placed in front of it.

## Prepare secrets

1. Copy `.env.production.example` to `.env`.
2. Generate independent secrets. Use URL-safe hexadecimal strings for PostgreSQL and Redis passwords because they are embedded in connection URLs:
   `openssl rand -hex 32`
3. Generate `JWT_ACCESS_SECRET` and `AI_WORKER_SHARED_SECRET` as independent random values of at least 32 bytes.
4. Generate the 32-byte model encryption key:
   `python -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"`
5. Set `WEB_ORIGIN` and `APP_PUBLIC_URL` to the exact public HTTPS origin. Never commit `.env`.

## Deploy

From the repository root:

```bash
docker compose --env-file .env -f docker-compose.production.yml config --quiet
docker compose --env-file .env -f docker-compose.production.yml build
docker compose --env-file .env -f docker-compose.production.yml up -d
docker compose --env-file .env -f docker-compose.production.yml ps
docker compose --env-file .env -f docker-compose.production.yml logs --tail=200 api web ai-worker
```

The API container applies checked-in Prisma migrations before starting. The web app listens on `127.0.0.1:WEB_PORT` on the host. Configure a reverse proxy (Caddy, Nginx, or a managed ingress) to terminate TLS and forward requests to that loopback port. Do not expose the API, PostgreSQL, Redis, or worker ports publicly.

## Health checks

- API liveness: `http://api:4000/api/health/live` inside the Compose network.
- API readiness: `http://api:4000/api/health` (checks PostgreSQL and Redis).
- Web: Compose health check requests the local Next.js origin.
- Worker: inspect container state and logs; task dispatch and callback failures are also visible through API task status.

Configure external uptime monitoring against the public HTTPS origin and the API readiness endpoint through a private monitoring network. Alert on repeated unhealthy containers, elevated 5xx responses, failed AI tasks, queue age, database storage, and backup failures. Never expose diagnostic endpoints or raw task prompts publicly.

## Backups and recovery

Back up PostgreSQL with `pg_dump -Fc` and retain encrypted off-host copies. Redis is a task queue/cache and must not be treated as the source of truth for projects or task history. Test restore into an isolated database before applying it to production. Preserve the model encryption key separately: losing it makes stored provider credentials unrecoverable. Project-level JSON archives can be exported by users as an additional portability layer, not as a substitute for database backups.

## Rollback

Keep the previous application image and the latest database backup before deploying. Application rollback is safe only when the previous image is compatible with the already-applied schema migrations. Do not automatically reverse migrations in production. If a migration is not backward compatible, use a forward fix or restore the verified database snapshot into a controlled recovery environment.

## Billing and email

Stripe and email are optional. Configure the Stripe secret, webhook secret, price IDs, and all matching plan quotas together; paid plans are not offered until the configuration is complete. Register `POST /api/billing/webhook` with Stripe and keep signature verification enabled. Configure Resend only when account-recovery email is required.

## Operational constraints

- Run a single API migration/startup owner during deployment; Prisma migration locking protects concurrent migration attempts, but a single deployment controller is easier to operate.
- Keep secrets in the deployment platform's secret manager rather than shell history or source control.
- Apply host firewall rules, patch base images regularly, and restrict outbound model-provider traffic according to the security runbook.
- This Compose file is a single-host baseline, not a high-availability architecture. Use managed PostgreSQL/Redis and a multi-replica orchestration platform for higher availability.
