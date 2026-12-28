#!/usr/bin/env bash
# Run once from the project root. Never print secrets to stdout.
set -euo pipefail
umask 077
domain=${1:?Usage: deploy/init-env.sh research.example.com}
if [[ ! $domain =~ ^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$ ]]; then
    echo "Expected a lowercase DNS hostname without scheme or port" >&2
    exit 1
fi
tmp=$(mktemp .env.nginx.XXXXXXXX)
trap 'rm -f -- "$tmp"' EXIT
{
    printf 'RESEARCH_DOMAIN=%s\n' "$domain"
    for key in POSTGRES_PASSWORD APP_DB_PASSWORD SESSION_SECRET REGISTER_INVITE_CODE; do
        value=$(openssl rand -hex 32)
        printf '%s=%s\n' "$key" "$value"
    done
    printf 'MAX_RESEARCHER_ACCOUNTS=200\nRESEARCH_NET_PREFIX=172.30.83\n'
} > "$tmp"
ln -T "$tmp" .env.nginx
