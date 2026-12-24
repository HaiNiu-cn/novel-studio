#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."
COMPOSE_FILE="tests/fixtures/docker-compose.backup.yml"
BACKUP_DIR="$(mktemp -d)"
export COMPOSE_PROJECT_NAME="novel-studio-restore-smoke-$RANDOM"
compose=(docker compose --env-file .env -f "$COMPOSE_FILE")

cleanup() {
  "${compose[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$BACKUP_DIR"
}
trap cleanup EXIT

echo "Starting isolated recovery fixture..."
"${compose[@]}" up -d postgres minio
for attempt in $(seq 1 30); do
  if "${compose[@]}" exec -T postgres pg_isready -U restore_test -d restore_test >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == "30" ]]; then
    "${compose[@]}" logs postgres minio
    exit 1
  fi
  sleep 2
done

"${compose[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U restore_test -d restore_test \
  -c "CREATE TABLE restore_smoke (id INTEGER PRIMARY KEY, value TEXT NOT NULL); INSERT INTO restore_smoke VALUES (1, 'before');"
"${compose[@]}" exec -T minio sh -c "printf 'before\\n' > /data/marker"

echo "Creating PostgreSQL and object-store backups..."
timeout 120s env COMPOSE_FILE="$COMPOSE_FILE" BACKUP_DIR="$BACKUP_DIR" bash scripts/backup-production.sh
db_backup="$(find "$BACKUP_DIR" -maxdepth 1 -name 'novel-studio-db-*.sql.gz' -print -quit)"
minio_backup="$(find "$BACKUP_DIR" -maxdepth 1 -name 'novel-studio-minio-*.tar.gz' -print -quit)"
[[ -n "$db_backup" && -n "$minio_backup" ]]

"${compose[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U restore_test -d restore_test \
  -c "UPDATE restore_smoke SET value = 'after' WHERE id = 1; INSERT INTO restore_smoke VALUES (2, 'after');"
"${compose[@]}" exec -T minio sh -c "printf 'after\\n' > /data/marker"

COMPOSE_FILE="$COMPOSE_FILE" ASSUME_YES=1 RESTORE_APP_SERVICES=0 \
  bash scripts/restore-production.sh "$db_backup" "$minio_backup"

restored_db="$("${compose[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U restore_test -d restore_test -tA -c "SELECT string_agg(value, ',' ORDER BY id) FROM restore_smoke")"
restored_marker="$("${compose[@]}" exec -T minio cat /data/marker)"
[[ "$restored_db" == "before" ]] || { echo "Database restore mismatch: $restored_db" >&2; exit 1; }
[[ "$restored_marker" == "before" ]] || { echo "Object-store restore mismatch: $restored_marker" >&2; exit 1; }

echo "Production backup/restore smoke test passed for PostgreSQL and object-store volumes."
