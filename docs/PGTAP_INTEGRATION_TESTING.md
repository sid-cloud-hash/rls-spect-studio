# pgTAP end-to-end integration testing

Status: opt-in harness, run locally and in CI. The RLSpect Studio application itself still never
opens a database connection and never executes a generated pack. This document covers the
separate harness that proves the generator's output is executable SQL.

## What this proves

- The pack produced by the real `generateTestPack()` function parses and runs on a disposable
  local Supabase database.
- Row-level security actually filters rows for the authored ownership policies: allowed
  operations succeed and cross-user operations affect nothing.
- The pack's runtime preflight fails before fixtures when the table is missing, is not an
  ordinary table, has RLS disabled, is effectively owned by `authenticated` without forced
  RLS, can be bypassed by `authenticated` (`SUPERUSER`/`BYPASSRLS`), gains a user-defined
  trigger or rewrite rule, or the acting role lacks an INSERT privilege — proving those
  failures are not silently reported as green assertions.
- A denied INSERT passes only on the exact RLS `WITH CHECK` message, not on any generic
  `42501` (such as a missing privilege).
- pgTAP reports failures as failures: an intentionally inverted expectation is reported
  `not ok` with a non-zero exit code.
- The whole run happens inside one transaction that ends with `rollback`.

It does not prove that a deployed project, another schema, or another policy shape behaves the
same way. It is a generator-execution check, not a security certification.

## Repository layout

| Path | Purpose |
| --- | --- |
| `supabase/config.toml` | Disposable project id `rls-spect-e2e`; seed disabled; only db/api/auth services enabled |
| `supabase/migrations/20261117090000_tasks_e2e.sql` | Harness schema: `public.tasks`, RLS, four ownership policies, explicit grants |
| `src/lib/e2e/harness.ts` | Defines cases A–G and calls `generateTestPack()` on the imported fixture |
| `scripts/generate-pgtap-e2e.mts` | Runs the generator and writes the pack into `supabase/tests/` |
| `supabase/tests/e2e-task-isolation-e2e-tasks_rls_test.sql` | Generated SQL, committed so reviewers can read exactly what runs |
| `supabase/tests/e2e-task-isolation-e2e-tasks_README.md` | Generator README (identities, fixtures, exclusions, rollback) |
| `scripts/local-target.sh` | Shared target verification: reads `project_id` and ports from `supabase/config.toml`, requires the exact `supabase_db_<project_id>` container and its published DB port, rejects linked/hosted targets |
| `scripts/verify-local-supabase.sh` | Refuses to continue unless the exact local project container and port are running |
| `scripts/run-pgtap-negative-controls.sh` | Six negative controls with `supabase db reset` restoration, an EXIT/INT/TERM restoration trap, and an explicit `RLSPECT_ALLOW_DISPOSABLE_RESET=1` opt-in |
| `.github/workflows/pgtap-e2e.yml` | Repeats the run on GitHub-hosted Ubuntu runners and sets the reset opt-in for the isolated job |

The migration file is also the SQL fixture that the harness feeds to `parseMigrationFiles()`, so
the DDL that is applied locally and the DDL the generator reasons about cannot drift apart.
`GRANT` statements produce parser warnings but do not change the table metadata used for
generation.

## Harness schema

```sql
create table public.tasks (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
```

`public.tasks` is the only table. RLS is enabled and there are four permissive policies, one per
operation, each of the form `owner_id = auth.uid()` restricted to `authenticated`. The migration
grants SELECT/INSERT/UPDATE/DELETE to `authenticated` explicitly; the generator does not infer
grants from static text and needs them to exist.

No seed data is loaded. Every row and every `auth.users` record is created inside the generated
test transaction and removed by its `rollback`.

## Cases

| Case | Operation | Acting identity | Expected | What it demonstrates |
| --- | --- | --- | --- | --- |
| A | SELECT | `user-a` | allow | Owner can read its own row |
| B | SELECT | `user-b` | deny | Non-owner cannot read a `user-a` row |
| C | INSERT | `user-a` | allow | Owner can insert a row owned by itself |
| D | INSERT | `user-b` | deny | Non-owner cannot insert a `user-a`-owned row (SQLSTATE 42501 **and** the exact RLS message) |
| E | UPDATE | `user-a` | allow | Owner can update its own row, and moving it to `user-b` is rejected by WITH CHECK |
| F | UPDATE | `user-b` | deny | Non-owner update affects zero rows |
| G | DELETE | `user-b` | deny | Non-owner delete affects zero rows |
| H | SELECT | `anon` | deny | An anonymous visitor cannot read a `user-a` row |
| I | INSERT | `anon` | deny | An anonymous visitor cannot insert a `user-a`-owned row (42501 and the exact RLS message) |
| J | DELETE | `user-a` | allow | Owner can delete its own row (rolled back inside the check) |
| K | INSERT | `user-a` | allow | Owner can insert into the partitioned `public.events` table (leaf partition `events_p0`) |

Every deny case is a **cross-user deny**. Cases B, D, F and G target the single deterministic
fixture row owned by `user-a`; the deny-side
fixture owner is the other configured identity, not a synthetic user. That change is covered by
unit tests in `src/lib/pgtap.test.ts` and `src/lib/e2e/harness.test.ts`.

## Generation, not hand-writing

```bash
npm run test:e2e:generate
```

The script parses `supabase/migrations/20261117090000_tasks_e2e.sql` and
`supabase/migrations/20261117200000_events_partitioned_e2e.sql`, builds the imported project,
suite and eleven scenarios (A–G ownership cases, H/I anon SELECT/INSERT denies, J permitted
DELETE, K partitioned-table INSERT), calls `generateTestPack()`, and refuses to write anything unless:

- status is `generated`,
- no scenario was excluded,
- exactly one assertion per case (eleven) was produced.

Output is deterministic. CI regenerates the pack and fails if `git status --porcelain --
supabase/tests` is not empty, so a committed file cannot drift from the generator.

The header comment in the generated file says **UNEXECUTED** because that is the app's provenance
statement at generation time: the application did not contact a database. The committed copy in
this repository is executed by the harness and CI, and the recorded output is described below.

## Recorded execution (2026-11-17)

Environment: Windows developer machine, Docker 29.5.3, Supabase CLI **3.1.0** (`npx
supabase@3.1.0`), PostgreSQL **17.11**, pgTAP **1.3.3** (from the stack's `extensions` schema),
pg_prove container 3.36.

```text
$ supabase db reset
Applying migration 20261117090000_tasks_e2e.sql...
Finished supabase db reset

$ supabase test db
supabase/tests/e2e-task-isolation-e2e-tasks_rls_test.sql .. ok
All tests successful.
Files=1, Tests=8
Result: PASS
```

`supabase test db` prints file-level results. Running the same generated file through psql gives
the per-assertion TAP detail:

```text
 1..8
 ok 1 - Scenario e2e-case-a: a permitted SELECT returns the fixture row.
 ok 2 - Scenario e2e-case-b: a denied SELECT reveals no fixture row.
 ok 3 - Scenario e2e-case-c: a permitted INSERT writes the owner row (owner_id = current user).
 ok 4 - Scenario e2e-case-d: a denied INSERT is rejected by the row-level security WITH CHECK policy.
 ok 5 - Scenario e2e-case-e: a permitted UPDATE affects the owner row.
 ok 6 - Scenario e2e-case-f: a denied UPDATE affects no rows.
 ok 7 - Scenario e2e-case-g: a denied DELETE affects no rows.
 ok 8 - Scenario e2e-case-h: a permitted INSERT writes the owner row (owner_id = current user).
```

This recording predates the current generator: it was made with `throws_ok(..., '42501', null,
...)` for case D and without the ownership-hijack check in case E. The committed pack has since
been regenerated (exact RLS message, `lives_ok` hijack check, "cross-user" descriptions, the
runtime preflight, and eleven assertions: cases H–J add anon and permitted-DELETE checks and
case K a partitioned-table INSERT) and is executed by CI; it has not been re-recorded here.

The generated file runs its dollar-quoted `do` preflight blocks between `select plan(11)`
and the first fixture. The delimiter is chosen from the complete block body, so an imported
identifier cannot terminate the block. The preflight is not counted in the plan; it raises an
exception and aborts the file when the table is missing, not an ordinary/partitioned table,
has RLS disabled, is bypassable by or effectively owned by `authenticated` without forced RLS,
has an enabled user-defined trigger on the table or any descendant partition, has a
non-`_RETURN` rewrite rule, or the acting role lacks schema/column/sequence privileges
needed by an INSERT assertion.

Catalog check on the same database: `pg_class.relrowsecurity = true` for `public.tasks` and four
policies (`tasks_select_own`, `tasks_insert_own`, `tasks_update_own`, `tasks_delete_own`).

### Negative controls

Seven runtime controls are automated in `scripts/run-pgtap-negative-controls.sh`, which CI runs
after the positive suite. Before any mutation the script resolves `project_id`, the API/DB
ports and the exact `supabase_db_<project_id>` container from `supabase/config.toml`, requires
`RLSPECT_ALLOW_DISPOSABLE_RESET=1`, rejects linked or hosted targets, and confirms the
configured DB port is published by that container. It never picks the first `supabase_db_*`
container.

Each control asserts a non-zero exit, a non-passing summary, and the intended preflight
message. The database is then restored with `supabase db reset` and the suite must pass again.
A trap restores after an unexpected failure; if restoration itself fails, the script reports
that clearly and still exits non-zero with the original failure.

Controls 1–6 were run on 2026-11-17 against the pinned local stack (PostgreSQL 17.11, pgTAP
1.3.3). Control 7 is added to the script for descendant-partition triggers and is executed by
CI; it is not claimed here as a local run.

| Control | Mutation | Intended diagnostic |
| --- | --- | --- |
| 1 | `alter table public.tasks disable row level security` | `row level security is disabled on public.tasks.` |
| 2 | `revoke insert on table public.tasks from authenticated` | `role authenticated lacks INSERT privilege on column public.tasks.id.` |
| 3 | `alter role authenticated bypassrls` (as `supabase_admin`) | `role authenticated has SUPERUSER or BYPASSRLS and can bypass row level security on public.tasks.` |
| 4 | `alter table public.tasks owner to authenticated` (as `supabase_admin`) | `role authenticated effectively owns public.tasks and row level security is not forced (relforcerowsecurity = false).` |
| 5 | `before delete` trigger returning `null` | `public.tasks or a descendant relation has an enabled user-defined trigger rls_spect_block_delete on public.tasks.` |
| 6 | `create rule … on delete to public.tasks do instead nothing` | `public.tasks has a user-defined rewrite rule rls_spect_block_delete.` |
| 7 | `before insert` trigger returning `null` on leaf partition `public.events_p0` | `public.events or a descendant relation has an enabled user-defined trigger rls_spect_block_leaf on public.events_p0.` |

Control 3 could not use the `postgres` role because the pinned stack protects `authenticated`
as a reserved role; the local superuser `supabase_admin` performs the alteration. Control 6
was supported by this PostgreSQL version, so it ran rather than being skipped. If `CREATE RULE`
were unsupported, the script would print an explicit `SKIP` line and the runtime preflight
would remain covered by unit tests; it would not silently continue.

Every failure happens before fixtures and before any assertion, so no `throws_ok` could absorb
it; the exit codes show the harness reports the failure rather than masking it.

An earlier manual control also inverted case B's expectation (`user-b` asserting it can read
`user-a`'s row). It was reported `not ok` with `Failed 1/1 subtests` and `Result: FAIL`, proving
the suite is not vacuous. That file was deleted after the check and never committed.

Taken together, the controls prove that RLS was genuinely filtering (the same row was visible
to case A and invisible to `user-b`), and that the pack refuses to run when the runtime RLS
setting is off, the execution role can bypass or effectively own the table, the tested
operation is masked by a trigger or rewrite rule, or a required privilege is missing.

## Local reproduction

Prerequisites: Docker running, and the pinned CLI available either as `supabase` on `PATH`
(`npm install --global supabase@3.1.0` or the CI action below) or via `SUPABASE_CLI=/path/to/supabase`.
When the binary is missing, the verification script falls back to `npx --yes supabase@3.1.0`.

```bash
npx --yes supabase@3.1.0 start
npx --yes supabase@3.1.0 db reset
npm run test:e2e:generate
bash scripts/verify-local-supabase.sh   # exact project container/port, unlinked local stack
npx --yes supabase@3.1.0 test db
RLSPECT_ALLOW_DISPOSABLE_RESET=1 bash scripts/run-pgtap-negative-controls.sh
npx --yes supabase@3.1.0 stop --no-backup
```

The negative-control script is destructive: it runs `supabase db reset`, which drops and
recreates the local database. Run it only against the disposable stack. The opt-in environment
variable is mandatory and the script refuses a linked or hosted target.

`supabase start` prints local-only endpoints (`http://127.0.0.1:54321`,
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`) and local default keys. Treat the
database as disposable; `supabase stop --no-backup` discards it.

## Reading the output

- `Result: PASS` with `Files=1, Tests=11` means all eleven assertions passed and the preflight did
  not raise.
- `RLSpect preflight failed: …` with `Result: FAIL` means the database did not meet the runtime
  precondition (missing table, wrong relkind, RLS disabled, a missing privilege, a bypassing
  or effectively owning role, or an unmodelled trigger/rewrite rule). Fix the schema or grants;
  do not remove the preflight.
- A `not ok` line names the scenario and shows `have`/`want`. A failure means the observed access
  disagreed with the authored expectation. Investigate the policy or fixture; do not edit the
  expected outcome to force a pass.
- A denied INSERT uses `throws_ok(sql, '42501', 'new row violates row-level security policy for
  table "tasks"', ...)` without `RETURNING`. SQLSTATE `42501` alone would also match a missing
  GRANT (`permission denied for table tasks`); the exact message proves the INSERT policy's check
  rejected the row. PostgreSQL evaluates the combined permissive check first and only a failing
  RESTRICTIVE policy names itself, so the unnamed message is the one a cross-user insert raises.
  The comparison assumes English server messages (`lc_messages`), the Supabase default.
- The permitted UPDATE (case E) is one `lives_ok` around a `DO` block: the owner-preserving
  update must affect exactly one row, and setting `owner_id` to the other user must raise that
  same RLS message; any other outcome or error fails the assertion. The `DO` block runs as
  `authenticated` and needs `USAGE` on `plpgsql` (granted to `PUBLIC` by default).
- The denied UPDATE and DELETE (cases F and G) are each one `lives_ok` around a `DO` block that
  raises if the write affected any row. The error escapes to `lives_ok`, whose subtransaction
  rolls the write back, so with RLS disabled F and G are `not ok` and the fixture row is intact
  for H. A setup `DO` block after the fixture insert aborts the file if the targeted row is
  missing, so no deny check can pass against an absent row.
- The transaction is rolled back whether assertions pass or fail. A failed run leaves no fixture
  behind.

## CI

`.github/workflows/pgtap-e2e.yml` runs on Ubuntu and:

1. installs from the lockfile and generates the pack with `npm run test:e2e:generate`,
2. fails if `git status --porcelain -- supabase/tests` shows changed or untracked files,
3. installs Supabase CLI `3.1.0` with `supabase/setup-cli` (v1, pinned by SHA) and reports `supabase --version`,
4. starts a fresh local stack with `supabase start`, which applies `supabase/migrations`,
5. runs `scripts/verify-local-supabase.sh` to confirm the CLI is unlinked and the exact
   `supabase_db_rls-spect-e2e` container publishes the configured DB port on `127.0.0.1`,
6. runs `supabase test db`, teeing the output to `pgtap-output/pgtap-test-db.txt`,
7. runs `scripts/run-pgtap-negative-controls.sh` with
   `RLSPECT_ALLOW_DISPOSABLE_RESET: '1'` (RLS off, INSERT revoked, BYPASSRLS, effective
   ownership, trigger, rewrite rule; each restored with `supabase db reset`), teeing the
   output to `pgtap-output/pgtap-negative-controls.txt`,
8. removes only the runtime preflight blocks from the CI working copy of the pack (the plan and
   every assertion stay identical), disables RLS on `public.tasks`, reruns `supabase test db
   --debug` into `pgtap-output/pgtap-rls-disabled.txt`, and runs
   `scripts/check-rls-mutation.mjs`, which fails unless every deny assertion is `not ok`. The
   preflight would otherwise abort the file before any assertion, which step 7 already proves,
9. stops the stack with `if: always()` and uploads `pgtap-output/` as an artifact.

## Scenarios that cannot be generated safely

The generator refuses scenarios it cannot prove from static text and lists each refusal with a
stable code. The full table lives in [PGTAP_EXPORT.md](PGTAP_EXPORT.md#eligibility-rules). The
ones most likely to appear in practice:

| Code | Why the harness cannot test it |
| --- | --- |
| `privileged-role` | `service_role` bypasses RLS; a pass there proves nothing about RLS |
| `anon-allow-unsupported` | Only anon **deny** checks are generated; a permitted anon check would need literal public policies and known grants |
| `owner-not-provable` / `owner-column-ambiguous` | The owner comparison is not provably `column = auth.uid()` |
| `restrictive-policy` | A restrictive policy could deny an expected-allow case |
| `deny-not-provable` | An applicable policy is not an owner comparison, so a cross-user fixture proves nothing |
| `columns-incomplete` / `fixture-column-unknown` / `foreign-key-unknown` | Fixtures cannot be built safely |

Excluded scenarios stay visible in the pack README. They are never counted as passes, and the
harness script fails if any of its eleven intended cases is excluded.

## Known limitations

- One table, one owner column, four permissive policies. Policies using joins, subqueries,
  custom claims, roles other than `authenticated` and `anon`, restrictive policies, triggers, or
  column-level privileges are outside the tested shapes. The preflight rejects enabled
  user-defined triggers and non-`_RETURN` rewrite rules even if a specific trigger would be
  harmless. The preflight checks the `authenticated` role only; the anon cases rely on RLS
  being enabled (checked) and on the RLS-disabled mutation run.
- The negative controls are destructive and local-only. `supabase db reset` drops and recreates
  the database; never run them against a project with data you need.
- The preflight reads catalog conditions. It does not prove the policy's security intent or
  that the recorded target was honest; the target remains self-declared.
- Static import cannot prove grants. The harness migration grants privileges explicitly
  (including `select, insert` to `anon`, so the anon deny cases H and I can only pass through
  RLS default-deny); other projects must provide equivalent grants themselves. A missing
  grant makes a check error or fail, never pass.
- pgTAP comes from the local stack image (1.3.3 with CLI 3.1.0). Upgrading the CLI may change the
  pgTAP version, and the generated header records the version the generator targets.
- The generated pack sets the acting identity with `set local request.jwt.claim.sub`; this was
  verified against the shipping `auth.uid()` in this stack. Implementations that only read
  `request.jwt.claims` would need an explicit claim object instead.
- Docker is required. GitHub-hosted Ubuntu runners provide it; the Windows development machine
  used for this recording needed Docker Desktop running.
- Timing shown by pgTAP (`0 wallclock secs`) is not a performance signal.
- A green run proves the generated SQL is executable against this disposable schema. It does not
  certify a hosted project, other tables, or production configuration.
