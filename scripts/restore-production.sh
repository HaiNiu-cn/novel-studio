#!/usr/bin/env bash
set -Eeuo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.production.yml}"
DB_BACKUP="${1:-}"
MINIO_BACKUP="${2:-}"
ASSUME_YES="${ASSUME_YES:-0}"

[[ -f .env ]] || { echo "Missing .env; copy and configure .env.example first." >&2; exit 1; }
[[ -f "$COMPOSE_FILE" ]] || { echo "Compose file not found: $COMPOSE_FILE" >&2; exit 1; }
[[ -n "$DB_BACKUP" && -f "$DB_BACKUP" ]] || { echo "Usage: $0 DATABASE.sql.gz [MINIO.tar.gz]" >&2; exit 1; }
gzip -t "$DB_BACKUP"
if [[ -n "$MINIO_BACKUP" ]]; then
  [[ -f "$MINIO_BACKUP" ]] || { echo "MinIO backup not found: $MINIO_BACKUP" >&2; exit 1; }
  tar -tzf "$MINIO_BACKUP" >/dev/null
fi

DB_BACKUP="$(cd "$(dirname "$DB_BACKUP")" && pwd)/$(basename "$DB_BACKUP")"
if [[ -n "$MINIO_BACKUP" ]]; then
  MINIO_BACKUP="$(cd "$(dirname "$MINIO_BACKUP")" && pwd)/$(basename "$MINIO_BACKUP")"
fi

if [[ "$ASSUME_YES" != "1" ]]; then
  echo "WARNING: this operation overwrites the production PostgreSQL database."
  [[ -n "$MINIO_BACKUP" ]] && echo "The MinIO data volume will also be replaced."
  read -r -p "Type RESTORE to continue: " confirmation
  [[ "$confirmation" == "RESTORE" ]] || { echo "Restore cancelled."; exit 1; }
fi

compose=(docker compose --env-file .env -f "$COMPOSE_FILE")
minio_container="$("${compose[@]}" ps -aq minio)"
"${compose[@]}" stop web ai-worker api minio

if [[ -n "$MINIO_BACKUP" ]]; then
  [[ -n "$minio_container" ]] || { echo "MinIO container not found; cannot restore object storage." >&2; exit 1; }
  docker run --rm --volumes-from "$minio_container" -v "$MINIO_BACKUP:/backup/minio.tar.gz:ro" alpine:3.21 sh -c 'find /data -mindepth 1 -maxdepth 1 -exec rm -rf {} + && tar -xzf /backup/minio.tar.gz -C /data'
fi

"${compose[@]}" exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION \"$POSTGRES_USER\";"'
gunzip -c "$DB_BACKUP" | "${compose[@]}" exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

"${compose[@]}" up -d minio
"${compose[@]}" run --rm minio-init
"${compose[@]}" run --rm migrate
"${compose[@]}" up -d api ai-worker web
"${compose[@]}" ps

echo "Restore completed. Verify /api/health and test representative projects before reopening traffic."
