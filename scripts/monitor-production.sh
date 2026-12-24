#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.production.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
WEB_PORT="${WEB_PORT:-3000}"
API_PORT="${API_PORT:-4000}"
BACKUP_MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
[[ -f .env ]] || { echo "Missing production .env file." >&2; exit 1; }
[[ -f "$COMPOSE_FILE" ]] || { echo "Missing production Compose file: $COMPOSE_FILE" >&2; exit 1; }
[[ "$BACKUP_MAX_AGE_HOURS" =~ ^[1-9][0-9]*$ ]] || { echo "BACKUP_MAX_AGE_HOURS must be a positive integer." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required." >&2; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "curl is required." >&2; exit 1; }

compose=(docker compose --env-file .env -f "$COMPOSE_FILE")
failures=()

fail() {
  failures+=("$1")
  echo "FAIL: $1" >&2
}

if ! "${compose[@]}" config --quiet; then
  fail "compose-config"
fi

check_container() {
  local service="$1" expected="$2" container state health
  container="$("${compose[@]}" ps -q "$service" 2>/dev/null || true)"
  if [[ -z "$container" ]]; then
    fail "container-$service-missing"
    return
  fi
  state="$(docker inspect --format '{{.State.Status}}' "$container" 2>/dev/null || true)"
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" 2>/dev/null || true)"
  if [[ "$expected" == "healthy" && "$health" != "healthy" ]]; then
    fail "container-$service-$health"
  elif [[ "$expected" == "running" && "$state" != "running" ]]; then
    fail "container-$service-$state"
  else
    echo "OK: $service ($expected)"
  fi
}

check_container postgres healthy
check_container redis healthy
check_container minio running
check_container api healthy
check_container ai-worker healthy
check_container web healthy

if ! curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$WEB_PORT/" >/dev/null; then
  fail "web-http"
else
  echo "OK: web HTTP"
fi

if ! timeout 10s "${compose[@]}" exec -T api node -e "fetch('http://127.0.0.1:$API_PORT/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
  fail "api-readiness"
else
  echo "OK: API readiness"
fi

mkdir -p "$BACKUP_DIR"
max_age_minutes=$((BACKUP_MAX_AGE_HOURS * 60))
if ! find "$BACKUP_DIR" -maxdepth 1 -type f -name 'novel-studio-db-*.sql.gz' -mmin "-$max_age_minutes" -print -quit | grep -q .; then
  fail "database-backup-stale-or-missing"
fi
if ! find "$BACKUP_DIR" -maxdepth 1 -type f -name 'novel-studio-minio-*.tar.gz' -mmin "-$max_age_minutes" -print -quit | grep -q .; then
  fail "object-store-backup-stale-or-missing"
fi

latest_db="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'novel-studio-db-*.sql.gz' -printf '%T@ %p\\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
if [[ -n "$latest_db" ]] && ! timeout 180s gzip -t "$latest_db"; then
  fail "database-backup-corrupt"
fi
latest_minio="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'novel-studio-minio-*.tar.gz' -printf '%T@ %p\\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
if [[ -n "$latest_minio" ]] && ! timeout 180s tar -tzf "$latest_minio" >/dev/null; then
  fail "object-store-backup-corrupt"
fi

disk_percent="$(df -P "$BACKUP_DIR" | awk 'NR == 2 { gsub(/%/, "", $5); print $5 }')"
if [[ "$disk_percent" =~ ^[0-9]+$ ]] && (( disk_percent >= 90 )); then
  fail "backup-volume-disk-usage-${disk_percent}-percent"
fi

if (("${#failures[@]}" > 0)); then
  printf -v failed_checks '%s,' "${failures[@]}"
  failed_checks="${failed_checks%,}"
  echo "Production monitoring failed: $failed_checks" >&2
  webhook="${SECURITY_ALERT_WEBHOOK_URL:-}"
  if [[ -n "$webhook" ]]; then
    payload="$(printf '{"event":"production_monitor_failed","occurredAt":"%s","details":{"checks":"%s"}}' "$(date -u +%FT%TZ)" "$failed_checks")"
    if ! curl --fail --silent --show-error --max-time 5 -H 'Content-Type: application/json' -d "$payload" "$webhook" >/dev/null; then
      echo "WARNING: monitor alert delivery failed." >&2
    fi
  fi
  exit 1
fi

echo "Production monitoring passed."
