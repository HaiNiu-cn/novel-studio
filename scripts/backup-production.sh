#!/usr/bin/env bash
set -Eeuo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.production.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
[[ -f .env ]] || { echo "Missing .env; copy and configure .env.example first." >&2; exit 1; }
[[ -f "$COMPOSE_FILE" ]] || { echo "Compose file not found: $COMPOSE_FILE" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
umask 077

compose=(docker compose --env-file .env -f "$COMPOSE_FILE")
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
db_name="novel-studio-db-$stamp.sql.gz"
minio_name="novel-studio-minio-$stamp.tar.gz"
db_tmp="$BACKUP_DIR/.$db_name.tmp"
minio_tmp="$BACKUP_DIR/.$minio_name.tmp"
minio_stopped=0

cleanup() {
  status=$?
  rm -f "$db_tmp" "$minio_tmp"
  if [[ "$minio_stopped" == "1" ]]; then
    if ! "${compose[@]}" start minio >/dev/null; then
      echo "ERROR: MinIO could not be restarted after backup." >&2
      status=1
    fi
  fi
  exit "$status"
}
trap cleanup EXIT

"${compose[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip -c > "$db_tmp"
gzip -t "$db_tmp"
mv "$db_tmp" "$BACKUP_DIR/$db_name"

minio_container="$("${compose[@]}" ps -q minio)"
[[ -n "$minio_container" ]] || { echo "MinIO container is not running; database backup was saved, but object-store backup failed." >&2; exit 1; }

# Stop MinIO before copying its filesystem volume so the archive is not taken
# while the object store is mutating metadata or erasure-coded data.
"${compose[@]}" stop minio
minio_stopped=1
docker run --rm --volumes-from "$minio_container" -v "$(cd "$BACKUP_DIR" && pwd):/backup" alpine:3.21 sh -c 'tar -czf "/backup/$1" -C /data .' sh ".$minio_name.tmp"
tar -tzf "$minio_tmp" >/dev/null
mv "$minio_tmp" "$BACKUP_DIR/$minio_name"
"${compose[@]}" start minio
minio_stopped=0

if [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] && (( RETENTION_DAYS > 0 )); then
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "novel-studio-db-*.sql.gz" -o -name "novel-studio-minio-*.tar.gz" \) -mtime +"$RETENTION_DAYS" -delete
fi

echo "Database backup: $BACKUP_DIR/$db_name"
echo "MinIO backup:    $BACKUP_DIR/$minio_name"
