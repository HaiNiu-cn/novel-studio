# Production deployment

The production Compose stack runs PostgreSQL, Redis, MinIO, the API, the AI worker, and the Next.js web application. Only the web container is published to the host, bound to loopback; terminate public HTTPS at a trusted reverse proxy.

## Prepare secrets

1. Copy `.env.example` to `.env`.
2. Set `NODE_ENV=production`.
3. Replace every development credential with a unique random secret. In particular set `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MODEL_SECRET_ENCRYPTION_KEY`, and `AI_WORKER_SHARED_SECRET`.
4. Pin both `MINIO_IMAGE` and `MINIO_MC_IMAGE` to tested compatible release tags or immutable digests. Do not use `latest` in production.
5. Set `WEB_ORIGIN` and `APP_PUBLIC_URL` to the public HTTPS origin. Keep the S3 access key and secret aligned with the MinIO credentials and set the bucket name. The one-shot `minio-init` service waits for MinIO and creates the bucket if it does not already exist.
6. Set `TRUSTED_PROXY_CIDRS` to the exact reverse-proxy source IP/CIDR. Do not trust arbitrary forwarded headers.
7. Configure email and Stripe variables only when those features are enabled. Follow [Billing setup](BILLING.md) for Stripe.

The Compose file supplies internal service addresses for PostgreSQL, Redis, API, worker, and MinIO. Do not override them with host-loopback addresses in production.

## Validate and start

```bash
docker compose -f docker-compose.production.yml config
docker compose -f docker-compose.production.yml build
docker compose -f docker-compose.production.yml up -d postgres redis minio
docker compose -f docker-compose.production.yml up -d migrate
docker compose -f docker-compose.production.yml up -d api ai-worker web
docker compose -f docker-compose.production.yml ps
```

The `migrate` one-shot service runs `prisma migrate deploy`. The API starts only after migrations succeed and Redis is healthy. API readiness is exposed at `/api/health`; liveness is exposed at `/api/health/live`.

Configure the host reverse proxy to forward HTTPS traffic to `127.0.0.1:WEB_PORT` (default 3000), preserve the original host and client IP headers, and use WebSocket/streaming-compatible proxy settings. The API, database, Redis, and MinIO ports are not published to the public host.

## Backups and recovery

- Back up PostgreSQL regularly with `pg_dump` and test restoring into a separate database.
- Back up the MinIO data volume and keep credentials outside the repository.
- Keep application JSON project archives as a separate user-level recovery mechanism; they do not replace database and object-store backups.
- Before upgrades, take a database snapshot and retain the previous image tags. Apply migrations before switching application traffic.
- Monitor `docker compose logs --since=15m api web ai-worker`, container health, disk usage, PostgreSQL capacity, Redis memory, and worker queue latency.

## Security checklist

- Never commit `.env`, production credentials, Stripe secrets, or bridge tokens.
- Keep PostgreSQL, Redis, MinIO, and API private to the Compose network.
- Use TLS at the reverse proxy and set `APP_PUBLIC_URL` / `WEB_ORIGIN` to HTTPS.
- Restrict trusted proxy CIDRs to the actual proxy.
- Rotate secrets through a planned deployment; changing the model encryption key requires re-encrypting stored model credentials first.
- Test migrations, backups, Stripe webhooks, and account recovery in staging before production rollout.
