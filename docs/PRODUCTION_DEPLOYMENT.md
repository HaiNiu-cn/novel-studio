# Production deployment

The production Compose stack runs PostgreSQL, Redis, MinIO, the API, the AI worker, and the Next.js web application. Only the web container is published to the host, bound to loopback; terminate public HTTPS at a trusted reverse proxy.

## Prepare secrets

1. Copy `.env.production.example` to `.env`; this template intentionally leaves production secrets blank.
2. Set `NODE_ENV=production`.
3. Fill every blank secret with a unique random value. In particular set `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MODEL_SECRET_ENCRYPTION_KEY`, and `AI_WORKER_SHARED_SECRET`.
4. Pin both `MINIO_IMAGE` and `MINIO_MC_IMAGE` to tested compatible release tags or immutable digests. Do not use `latest` in production.
5. Set `WEB_ORIGIN` and `APP_PUBLIC_URL` to the public HTTPS origin. Keep the S3 access key and secret aligned with the MinIO credentials and set the bucket name. The one-shot `minio-init` service waits for MinIO and creates the bucket if it does not already exist.
6. Set `TRUSTED_PROXY_CIDRS` to the exact reverse-proxy source IP/CIDR. Do not trust arbitrary forwarded headers. Set `AUDIT_LOG_RETENTION_DAYS` to the approved policy (30–3650 days) and optionally configure `SECURITY_ALERT_WEBHOOK_URL`.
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

Run the bundled scripts from the repository root:

```bash
bash scripts/backup-production.sh
bash scripts/restore-production.sh ./backups/novel-studio-db-YYYYMMDDTHHMMSSZ.sql.gz ./backups/novel-studio-minio-YYYYMMDDTHHMMSSZ.tar.gz
```

The restore script requires an explicit `RESTORE` confirmation (or `ASSUME_YES=1` for controlled automation) and stops application traffic before replacing data. Validate backups in an isolated environment before relying on them.

- The scripts create compressed backups but do not encrypt them. Encrypt backup files with your KMS/age/GPG workflow before off-host storage and restrict filesystem permissions.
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


## Automated deployment from GitHub Actions

The repository includes a manual `Deploy Production` workflow. It deploys the tested `main` branch to a Linux host over SSH; it does not run automatically on every push.

Configure a GitHub Environment named `production` and add these environment secrets:

- `PRODUCTION_HOST`: production server DNS name or IPv4 address.
- `PRODUCTION_USER`: SSH account with permission to run Docker Compose.
- `PRODUCTION_SSH_PRIVATE_KEY`: private key for that account.
- `PRODUCTION_SSH_KNOWN_HOSTS`: verified host-key line(s), obtained through a trusted channel.
- `PRODUCTION_APP_DIR`: absolute application directory, for example `/srv/novel-studio`.

Before the first run, provision Docker Engine and the Docker Compose plugin on the host, create the application directory, and place a fully configured `.env` file there. The workflow deliberately excludes `.env` and `backups/` from release transfer so deployment cannot overwrite production secrets or existing backups. Configure a reverse proxy and HTTPS certificate separately; the application web port is bound to loopback by default.

The remote deployment script validates Compose configuration, starts PostgreSQL/Redis/MinIO, creates a pre-deployment backup, builds production images, applies migrations, starts the application services, and waits for API, worker, web, and HTTP health checks. A failed deployment returns a non-zero workflow result and prints service logs. It does not automatically roll back database migrations; retain backups and use the documented restore procedure if recovery is required.

The workflow has not been run against a production host until the above environment secrets and server are configured.


## Scheduled production monitoring

Run `scripts/monitor-production.sh` from the application directory using the same production `.env`. It checks Compose configuration, PostgreSQL and Redis health, MinIO availability, API/worker/web health, browser-facing HTTP, API readiness, backup freshness, and backup-volume disk pressure. Failures return a non-zero exit code and are sent to `SECURITY_ALERT_WEBHOOK_URL` when configured.

Example cron entry (run every five minutes):

```cron
*/5 * * * * cd /srv/novel-studio && BACKUP_MAX_AGE_HOURS=26 bash scripts/monitor-production.sh >> /var/log/novel-studio-monitor.log 2>&1
```

Schedule `scripts/backup-production.sh` separately at least daily; monitoring only verifies that recent database and MinIO archives exist and does not create backups. Configure log rotation for the monitor log and use an alert receiver with deduplication/rate limiting to avoid repeated notifications during a prolonged outage. The monitor checks local container health and loopback HTTP only; use an external uptime probe to verify public DNS, TLS, reverse proxy, and internet reachability.
