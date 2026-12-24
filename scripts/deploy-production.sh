#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.production.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
WEB_PORT="${WEB_PORT:-3000}"
compose=(docker compose --env-file .env -f "$COMPOSE_FILE")

[[ -f .env ]] || { echo "Missing production .env file." >&2; exit 1; }
[[ -f "$COMPOSE_FILE" ]] || { echo "Missing production Compose file: $COMPOSE_FILE" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required." >&2; exit 1; }
docker compose version >/dev/null

on_error() {
  status=$?
  echo "Deployment failed; collecting service logs. Existing backups are preserved." >&2
  "${compose[@]}" logs --tail=100 postgres redis minio api ai-worker web 2>/dev/null || true
  exit "$status"
}
trap on_error ERR

wait_for_healthy() {
  local service="$1"
  local container status
  for attempt in $(seq 1 60); do
    container="$("${compose[@]}" ps -q "$service")"
    if [[ -n "$container" ]]; then
      status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || true)"
      if [[ "$status" == "healthy" ]]; then
        echo "$service is healthy."
        return 0
      fi
    fi
    sleep 5
  done
  echo "Timed out waiting for $service to become healthy." >&2
  "${compose[@]}" logs --tail=100 "$service" || true
  return 1
}

echo "Validating production configuration..."
"${compose[@]}" config --quiet

echo "Starting database, cache, and object storage..."
"${compose[@]}" up -d postgres redis minio
wait_for_healthy postgres
wait_for_healthy redis

echo "Waiting for MinIO and ensuring the bucket exists..."
"${compose[@]}" run --rm minio-init

echo "Creating a pre-deployment backup..."
COMPOSE_FILE="$COMPOSE_FILE" BACKUP_DIR="$BACKUP_DIR" bash scripts/backup-production.sh

echo "Building production images..."
"${compose[@]}" build --pull

echo "Applying database migrations..."
"${compose[@]}" run --rm migrate

echo "Starting application services..."
"${compose[@]}" up -d --remove-orphans

wait_for_healthy api
wait_for_healthy ai-worker
wait_for_healthy web

echo "Verifying browser-facing HTTP response..."
for attempt in $(seq 1 30); do
  if curl --fail --silent "http://127.0.0.1:$WEB_PORT/" >/dev/null; then
    echo "Production web endpoint returned HTTP successfully."
    "${compose[@]}" ps
    echo "Deployment completed. Backup files are stored in $BACKUP_DIR."
    trap - ERR
    exit 0
  fi
  sleep 2
done

echo "Production web endpoint did not become ready." >&2
"${compose[@]}" logs --tail=100 web
exit 1
