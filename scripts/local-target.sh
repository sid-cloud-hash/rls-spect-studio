#!/usr/bin/env bash
# Shared local-target verification for the disposable pgTAP harness.
# Sourced by verify-local-supabase.sh and run-pgtap-negative-controls.sh.
# Never selects a container by pattern: the exact project id from
# supabase/config.toml decides which container and port must be running.

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

load_local_config() {
  local root config
  root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  config="$root/supabase/config.toml"
  [[ -f "$config" ]] || fail "missing $config"

  SUPABASE_PROJECT_ID="$(
    awk -F= '
      $0 ~ /^[[:space:]]*project_id[[:space:]]*=/ {
        value = $2
        gsub(/[[:space:]"]/, "", value)
        print value
        exit
      }
    ' "$config"
  )"
  [[ -n "$SUPABASE_PROJECT_ID" ]] || fail 'supabase/config.toml does not declare project_id'

  SUPABASE_API_PORT="$(config_section_port "$config" '[api]')"
  SUPABASE_DB_PORT="$(config_section_port "$config" '[db]')"
  [[ "$SUPABASE_API_PORT" =~ ^[0-9]+$ ]] || fail 'supabase/config.toml does not declare an API port'
  [[ "$SUPABASE_DB_PORT" =~ ^[0-9]+$ ]] || fail 'supabase/config.toml does not declare a DB port'
}

config_section_port() {
  local config="$1" section="$2"
  awk -v section="$section" '
    /^[[:space:]]*\[/ {
      current = $0
      gsub(/[[:space:]]/, "", current)
    }
    current == section && /^[[:space:]]*port[[:space:]]*=/ {
      value = $0
      gsub(/[^0-9]/, "", value)
      print value
      exit
    }
  ' "$config"
}

resolve_supabase_cli() {
  SUPABASE_CLI_CMD=(supabase)
  if command -v supabase >/dev/null 2>&1; then
    return
  fi
  if [[ -n "${SUPABASE_CLI:-}" ]]; then
    SUPABASE_CLI_CMD=("$SUPABASE_CLI")
    return
  fi
  if command -v npx >/dev/null 2>&1; then
    SUPABASE_CLI_CMD=(npx --yes "supabase@${SUPABASE_CLI_VERSION:-3.1.0}")
    echo 'supabase CLI not on PATH; using pinned npx fallback'
    return
  fi
  fail 'supabase CLI not found; install it or set SUPABASE_CLI to its path'
}

verify_local_target() {
  load_local_config
  resolve_supabase_cli
  command -v docker >/dev/null 2>&1 || fail 'docker is required to verify the local target'

  local status container running mapping
  status="$("${SUPABASE_CLI_CMD[@]}" status)" || fail 'supabase status failed; start the local stack first'

  grep -qF 'Not linked.' <<<"$status" ||
    fail 'the CLI is linked to a hosted project; this harness requires an unlinked local stack'

  grep -qF "http://127.0.0.1:${SUPABASE_API_PORT}" <<<"$status" ||
    fail "the API URL is not the expected local stack on 127.0.0.1:${SUPABASE_API_PORT}"
  grep -qF "postgresql://postgres:postgres@127.0.0.1:${SUPABASE_DB_PORT}/postgres" <<<"$status" ||
    fail "the DB URL is not the expected local stack on 127.0.0.1:${SUPABASE_DB_PORT}"

  if grep -qiE 'supabase\.(co|in)|pooler\.supabase' <<<"$status"; then
    fail 'a hosted Supabase endpoint appeared in status output'
  fi

  local variable value
  for variable in SUPABASE_DB_URL DATABASE_URL; do
    value="${!variable:-}"
    if [[ -n "$value" && ! "$value" =~ ^postgres(ql)?://postgres:postgres@(127\.0\.0\.1|localhost):${SUPABASE_DB_PORT}/ ]]; then
      fail "$variable points outside the local stack on port ${SUPABASE_DB_PORT}"
    fi
  done

  container="supabase_db_${SUPABASE_PROJECT_ID}"
  running="$(docker ps --format '{{.Names}}')" || fail 'docker ps failed'
  grep -Fxq "$container" <<<"$running" ||
    fail "the expected container $container is not running; refusing to pick another supabase_db_* container"

  mapping="$(docker port "$container" 5432/tcp)" ||
    fail "cannot read the port mapping for $container"
  grep -Eq "(:|^)${SUPABASE_DB_PORT}$" <<<"$mapping" ||
    fail "container $container does not publish PostgreSQL on the configured port ${SUPABASE_DB_PORT} (got: ${mapping:-none})"

  SUPABASE_CONTAINER="$container"
  echo "Target: unlinked local stack (API http://127.0.0.1:${SUPABASE_API_PORT}, DB 127.0.0.1:${SUPABASE_DB_PORT})"
  echo "Project: ${SUPABASE_PROJECT_ID}"
  echo "Container: ${SUPABASE_CONTAINER}"
}
