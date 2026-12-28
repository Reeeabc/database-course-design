#!/usr/bin/env bash
# Run as the deployment user. Use the Postgres 18 tools inside this project's db.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
dir=${BACKUP_DIR:-/var/backups/research-projects}
mkdir -p -- "$dir"
exec 9>"$dir/.backup.lock"
flock -n 9 || { echo "Backup already running" >&2; exit 1; }

db=(docker compose --env-file .env.nginx -f compose.nginx.yaml exec -T db)
tmp=$(mktemp "$dir/.research_projects.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
"${db[@]}" pg_dump -U postgres -d research_projects -Fc > "$tmp"
"${db[@]}" pg_restore --list < "$tmp" > /dev/null
# Read compressed data blocks too. Listing the archive only checks its index.
"${db[@]}" pg_restore --file=/dev/null < "$tmp"
archive="$dir/research_projects_$(date -u +%Y%m%dT%H%M%SZ).dump"
ln -T "$tmp" "$archive"
find "$dir" -maxdepth 1 -type f -name 'research_projects_????????T??????Z.dump' -mmin +10079 -delete
printf 'Verified backup: %s\n' "$archive"
