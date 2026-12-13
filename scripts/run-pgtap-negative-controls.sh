#!/usr/bin/env bash
# Negative controls for the generated pgTAP pack against the disposable local
# stack. Each control must fail for the intended reason, and the pack must pass
# again after the database is restored.
#
# WARNING: this script is destructive. It runs `supabase db reset`, which drops
# and recreates the local database for the project in supabase/config.toml.
# It refuses to run unless RLSPECT_ALLOW_DISPOSABLE_RESET=1 and the exact
# local container/port match the repository configuration.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/local-target.sh
source "$script_dir/local-target.sh"

if [[ "${RLSPECT_ALLOW_DISPOSABLE_RESET:-}" != '1' ]]; then
  fail 'refusing to run destructive controls: set RLSPECT_ALLOW_DISPOSABLE_RESET=1 to allow supabase db reset on the disposable local stack'
fi

verify_local_target

mkdir -p pgtap-output
mutation_active=0

restore_db() {
  echo '== Restore with supabase db reset (destructive: recreates the local database) =='
  "${SUPABASE_CLI_CMD[@]}" db reset
}

cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$mutation_active" -eq 1 ]]; then
    echo 'WARNING: an unexpected failure occurred after a database mutation; attempting restoration.' >&2
    if restore_db; then
      echo 'Database restored after the unexpected failure.' >&2
    else
      printf '%s\n' 'ERROR: restoration failed; the disposable database may be left mutated. Run supabase db reset manually.' >&2
      if [[ "$status" -eq 0 ]]; then status=1; fi
    fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

psql_exec() {
  docker exec -i "$SUPABASE_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "$1" >/dev/null
}

psql_admin_exec() {
  docker exec -i "$SUPABASE_CONTAINER" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c "$1" >/dev/null
}

psql_stdin() {
  docker exec -i "$SUPABASE_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 >/dev/null
}

run_tests() {
  local label="$1" expectation="$2" pattern="${3:-}" output status
  output="$(mktemp)"
  set +e
  "${SUPABASE_CLI_CMD[@]}" test db >"$output" 2>&1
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
    [[ -n "$pattern" ]] || fail "$label: a negative control requires an intended diagnostic pattern"
    grep -qF "$pattern" "pgtap-output/${label}.txt" ||
      fail "$label: expected the failure to mention: $pattern"
    if grep -q 'Result: PASS' "pgtap-output/${label}.txt"; then
      fail "$label: a failing control still reported Result: PASS"
    fi
  fi
}

echo '== Negative control 1: RLS disabled on the fixture table =='
mutation_active=1
psql_exec 'alter table public.tasks disable row level security;'
run_tests 'negative-rls-disabled' 'fail' 'row level security is disabled on public.tasks'
restore_db
mutation_active=0
run_tests 'restored-after-rls-disabled' 'pass'

echo '== Negative control 2: authenticated INSERT privilege revoked =='
mutation_active=1
psql_exec 'revoke insert on table public.tasks from authenticated;'
run_tests 'negative-insert-revoked' 'fail' 'lacks INSERT privilege'
restore_db
mutation_active=0
run_tests 'restored-after-insert-revoked' 'pass'

echo '== Negative control 3: authenticated can bypass RLS =='
# Supabase protects reserved roles from the postgres role. supabase_admin is the
# local superuser, so this control uses it while keeping the tested role intact.
mutation_active=1
psql_admin_exec 'alter role authenticated bypassrls;'
run_tests 'negative-bypassrls' 'fail' 'role authenticated has SUPERUSER or BYPASSRLS'
restore_db
mutation_active=0
run_tests 'restored-after-bypassrls' 'pass'

echo '== Negative control 4: authenticated effectively owns the tested table =='
mutation_active=1
psql_admin_exec 'alter table public.tasks owner to authenticated;'
run_tests 'negative-effective-owner' 'fail' 'effectively owns public.tasks and row level security is not forced'
restore_db
mutation_active=0
run_tests 'restored-after-effective-owner' 'pass'

echo '== Negative control 5: BEFORE DELETE trigger masks the tested operation =='
mutation_active=1
psql_stdin <<'SQL' || fail 'could not create the trigger negative control'
begin;
create function public.rls_spect_block_delete() returns trigger
language plpgsql as $$
begin
  return null;
end;
$$;
create trigger rls_spect_block_delete
before delete on public.tasks
for each row execute function public.rls_spect_block_delete();
commit;
SQL
run_tests 'negative-trigger' 'fail' 'enabled user-defined trigger rls_spect_block_delete'
restore_db
mutation_active=0
run_tests 'restored-after-trigger' 'pass'

echo '== Negative control 6: user-defined rewrite rule masks the tested operation =='
if psql_stdin <<'SQL'
begin;
create rule rls_spect_block_delete as
on delete to public.tasks do instead nothing;
commit;
SQL
then
  mutation_active=1
  run_tests 'negative-rewrite-rule' 'fail' 'has a user-defined rewrite rule rls_spect_block_delete'
  restore_db
  mutation_active=0
  run_tests 'restored-after-rewrite-rule' 'pass'
else
  # PostgreSQL refuses rewrite rules in some configurations. This is not a
  # silent skip: the limitation is reported and the runtime preflight remains
  # covered by the unit tests.
  echo 'SKIP: CREATE RULE is unsupported in this environment; the rewrite-rule negative control was not executed.' >&2
fi

echo '== Negative control 7: trigger on a descendant partition masks the tested table =='
mutation_active=1
psql_stdin <<'SQL' || fail 'could not create the leaf-partition trigger negative control'
begin;
create function public.rls_spect_block_leaf() returns trigger
language plpgsql as $$
begin
  return null;
end;
$$;
create trigger rls_spect_block_leaf
before insert on public.events_p0
for each row execute function public.rls_spect_block_leaf();
commit;
SQL
run_tests 'negative-descendant-trigger' 'fail' 'or a descendant relation has an enabled user-defined trigger rls_spect_block_leaf'
restore_db
mutation_active=0
run_tests 'restored-after-descendant-trigger' 'pass'

echo 'All executed pgTAP negative controls failed for the intended reason and restored to a passing run.'
