#!/usr/bin/env bash
# Refuses to continue unless the Supabase CLI is talking to the disposable
# local stack started by `supabase start` in this repository.
set -euo pipefail

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

supabase_cli=(supabase)
if ! command -v supabase >/dev/null 2>&1; then
  if [[ -n "${SUPABASE_CLI:-}" ]]; then
    supabase_cli=("$SUPABASE_CLI")
  elif command -v npx >/dev/null 2>&1; then
    supabase_cli=(npx --yes "supabase@${SUPABASE_CLI_VERSION:-3.1.0}")
    echo "supabase CLI not on PATH; using pinned npx fallback"
  else
    fail 'supabase CLI not found; install it or set SUPABASE_CLI to its path'
  fi
fi

status="$("${supabase_cli[@]}" status)"

grep -qF 'Not linked.' <<<"$status" ||
  fail 'the CLI is linked to a hosted project; this harness requires an unlinked local stack'

grep -qF 'http://127.0.0.1:54321' <<<"$status" ||
  fail 'the API URL is not the local stack on 127.0.0.1:54321'
grep -qF 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' <<<"$status" ||
  fail 'the DB URL is not the local stack on 127.0.0.1:54322'

if grep -qiE 'supabase\.co|supabase\.in' <<<"$status"; then
  fail 'a hosted Supabase endpoint appeared in status output'
fi

for variable in SUPABASE_DB_URL DATABASE_URL; do
  value="${!variable:-}"
  if [[ -n "$value" && ! "$value" =~ ^postgres(ql)?://postgres:postgres@(127\.0\.0\.1|localhost):54322/ ]]; then
    fail "$variable points outside the local stack"
  fi
done

container="$(docker ps --format '{{.Names}}' | grep -E '^supabase_db_' | head -n 1)"
[[ -n "$container" ]] || fail 'no local supabase_db container is running'

echo "Target: unlinked local stack (API http://127.0.0.1:54321, DB 127.0.0.1:54322)"
echo "Container: $container"

identity="$(docker exec "$container" psql -U postgres -d postgres -Atc \
  "select current_database() || ' via ' || current_setting('server_version')")"
echo "Database responds: $identity"
