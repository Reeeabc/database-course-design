#!/usr/bin/env bash
# Explicit first install only. Never run from the API entrypoint or on upgrade.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
    --demo|--empty) ;;
    *) echo "Usage: deploy/init-db.sh --demo | --empty" >&2; exit 2 ;;
esac

sql=(docker compose --env-file .env.nginx -f compose.nginx.yaml exec -T db
     psql -X -v ON_ERROR_STOP=1 -U postgres -d research_projects)
empty=$("${sql[@]}" -Atc "
    SELECT NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'research_app')
       AND NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
                         AND n.nspname NOT LIKE 'pg_toast%')")
if [[ $empty != t ]]; then
    echo "Existing database objects or role detected. Stop and review migrations." >&2
    exit 1
fi
# Read the generated hex password without sourcing a shell file or logging a URI.
password=$(sed -n 's/^APP_DB_PASSWORD=//p' .env.nginx)
if [[ ! $password =~ ^[a-f0-9]{64}$ || ${APP_DB_PASSWORD-$password} != "$password" ]]; then
    echo "Expected the generated APP_DB_PASSWORD without a shell override" >&2
    exit 1
fi
"${sql[@]}" -c 'CREATE ROLE research_app LOGIN'
printf '%s\n%s\n' "$password" "$password" | "${sql[@]}" -c '\password research_app'
unset password
"${sql[@]}" < backend/sql/001_schema.sql
if [[ $1 == --demo ]]; then
    "${sql[@]}" < backend/sql/002_seed.sql
fi
"${sql[@]}" < backend/sql/003_app_grants.sql
