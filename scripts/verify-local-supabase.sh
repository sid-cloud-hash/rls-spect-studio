#!/usr/bin/env bash
# Refuses to continue unless the Supabase CLI is talking to the disposable
# local stack started by `supabase start` for the project declared in
# supabase/config.toml. The exact container and published DB port are verified;
# a container is never selected by pattern.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/local-target.sh
source "$script_dir/local-target.sh"

verify_local_target

identity="$(docker exec "$SUPABASE_CONTAINER" psql -U postgres -d postgres -Atc \
  "select current_database() || ' via PostgreSQL ' || current_setting('server_version')")"
echo "Database responds: $identity"
