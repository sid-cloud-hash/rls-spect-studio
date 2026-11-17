#!/usr/bin/env bash
# Negative controls for the generated pgTAP pack against the disposable local
# stack. Each control must fail for the intended reason, and the pack must pass
# again after the database is restored with `supabase db reset`.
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

container="$(docker ps --format '{{.Names}}' | grep -E '^supabase_db_' | head -n 1 || true)"
[[ -n "$container" ]] || fail 'no local supabase_db container is running'

mkdir -p pgtap-output

psql_exec() {
  docker exec -i "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "$1" >/dev/null
}

run_tests() {
  local label="$1" expectation="$2" pattern="${3:-}" output status
  output="$(mktemp)"
  set +e
  "${supabase_cli[@]}" test db >"$output" 2>&1
  status=$?
  set -e
  cat "$output"
  cp "$output" "pgtap-output/${label}.txt"
  rm -f "$output"

  if [[ "$expectation" == 'pass' ]]; then
    [[ "$status" -eq 0 ]] || fail "$label: expected exit 0 but got $status"
    grep -q 'Result: PASS' "pgtap-output/${label}.txt" ||
      fail "$label: expected a passing pg_prove summary"
  else
    [[ "$status" -ne 0 ]] || fail "$label: expected a non-zero exit status but got 0"
    grep -qF "$pattern" "pgtap-output/${label}.txt" ||
      fail "$label: expected the failure to mention: $pattern"
    if grep -q 'Result: PASS' "pgtap-output/${label}.txt"; then
      fail "$label: a failing control still reported Result: PASS"
    fi
  fi
}

echo '== Negative control 1: RLS disabled on the fixture table =='
psql_exec 'alter table public.tasks disable row level security;'
run_tests 'negative-rls-disabled' 'fail' 'row level security is disabled on public.tasks'

echo '== Restore with supabase db reset =='
"${supabase_cli[@]}" db reset
run_tests 'restored-after-rls-disabled' 'pass'

echo '== Negative control 2: authenticated INSERT privilege revoked =='
psql_exec 'revoke insert on table public.tasks from authenticated;'
run_tests 'negative-insert-revoked' 'fail' 'lacks INSERT privilege'

echo '== Restore with supabase db reset =='
"${supabase_cli[@]}" db reset
run_tests 'restored-after-insert-revoked' 'pass'

echo 'All pgTAP negative controls failed for the intended reason and restored to a passing run.'
