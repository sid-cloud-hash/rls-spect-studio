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
  ordinary table, has RLS disabled, or the acting role lacks an INSERT privilege — proving
  those failures are not silently reported as green assertions.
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
| `scripts/verify-local-supabase.sh` | Refuses to continue unless the CLI target is the local stack |
| `scripts/run-pgtap-negative-controls.sh` | Disables RLS and revokes INSERT, proves the pack fails for each reason, and restores with `supabase db reset` |
| `.github/workflows/pgtap-e2e.yml` | Repeats the run on GitHub-hosted Ubuntu runners |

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
| D | INSERT | `user-b` | deny | Non-owner cannot insert a `user-a`-owned row (SQLSTATE 42501 with the exact RLS message) |
| E | UPDATE | `user-a` | allow | Owner can update its own row |
| F | UPDATE | `user-b` | deny | Non-owner update affects zero rows |
| G | DELETE | `user-b` | deny | Non-owner delete affects zero rows |

Cases B, D, F and G target the single deterministic fixture row owned by `user-a`; the deny-side
fixture owner is the other configured identity, not a synthetic user. That change is covered by
unit tests in `src/lib/pgtap.test.ts` and `src/lib/e2e/harness.test.ts`.

## Generation, not hand-writing

```bash
npm run test:e2e:generate
```

The script parses `supabase/migrations/20261117090000_tasks_e2e.sql`, builds the imported project,
suite and seven scenarios, calls `generateTestPack()`, and refuses to write anything unless:

- status is `generated`,
- no scenario was excluded,
- exactly seven assertions were produced.

Output is deterministic. CI regenerates the pack and fails on `git diff --exit-code --
supabase/tests`, so a committed file cannot drift from the generator.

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
Files=1, Tests=7
Result: PASS
```

`supabase test db` prints file-level results. Running the same generated file through psql gives
the per-assertion TAP detail:

```text
 1..7
 ok 1 - Scenario e2e-case-a: a permitted SELECT returns the fixture row.
 ok 2 - Scenario e2e-case-b: a denied SELECT reveals no fixture row.
 ok 3 - Scenario e2e-case-c: a permitted INSERT writes the owner row (owner_id = current user).
 ok 4 - Scenario e2e-case-d: a denied INSERT is rejected by the row-level security WITH CHECK policy.
 ok 5 - Scenario e2e-case-e: a permitted UPDATE affects the owner row.
 ok 6 - Scenario e2e-case-f: a denied UPDATE affects no rows.
 ok 7 - Scenario e2e-case-g: a denied DELETE affects no rows.
```

Case D's `throws_ok` uses SQLSTATE `42501` **and** the exact message
`new row violates row-level security policy for table "tasks"`. This run against PostgreSQL
17.11 is the empirical check that those details are correct for the pinned stack; the previous
`null` message, which would also accept a privilege error, is gone.

The generated file also runs its `do $rls_preflight$` block between `select plan(7)` and the
first fixture. It is not counted in the plan; it raises an exception and aborts the file when
the table is missing, not an ordinary/partitioned table, has RLS disabled, or the acting role
lacks schema/column/sequence privileges needed by an INSERT assertion.

Catalog check on the same database: `pg_class.relrowsecurity = true` for `public.tasks` and four
policies (`tasks_select_own`, `tasks_insert_own`, `tasks_update_own`, `tasks_delete_own`).

### Negative controls

Two runtime controls are automated in `scripts/run-pgtap-negative-controls.sh`, which CI runs
after the positive suite. The script never hides a non-zero exit code: it asserts that the run
failed, that `Result: FAIL` is present, and that the intended message caused the failure. It
then restores the database with `supabase db reset` and asserts the suite passes again.

**Control 1 — RLS disabled on the fixture table.** Run on 2026-11-17 against the pinned local
stack:

```text
$ docker exec … psql -c 'alter table public.tasks disable row level security;'
$ supabase test db
ERROR:  RLSpect preflight failed: row level security is disabled on public.tasks.
CONTEXT:  PL/pgSQL function inline_code_block line 21 at RAISE
… .. Dubious, test returned 3
Result: FAIL
error running container: exit 1

$ supabase db reset && supabase test db
All tests successful.
Files=1, Tests=7
Result: PASS
```

**Control 2 — authenticated INSERT privilege revoked.**

```text
$ docker exec … psql -c 'revoke insert on table public.tasks from authenticated;'
$ supabase test db
ERROR:  RLSpect preflight failed: role authenticated lacks INSERT privilege on column public.tasks.id.
CONTEXT:  PL/pgSQL function inline_code_block line 30 at RAISE
… .. Dubious, test returned 3
Result: FAIL

$ supabase db reset && supabase test db
Files=1, Tests=7
Result: PASS
```

Both failures happen before fixtures and before any assertion, so no `throws_ok` could absorb
them; the exit codes show the harness reports the failure rather than masking it.

An earlier manual control also inverted case B's expectation (`user-b` asserting it can read
`user-a`'s row). It was reported `not ok` with `Failed 1/1 subtests` and `Result: FAIL`, proving
the suite is not vacuous. That file was deleted after the check and never committed.

Taken together, the controls prove that RLS was genuinely filtering (the same row was visible
to case A and invisible to `user-b`), that the pack refuses to run when the runtime RLS setting
is off, and that a missing privilege is reported as a privilege failure rather than as an RLS
denial.

## Local reproduction

Prerequisites: Docker running, and the pinned CLI available either as `supabase` on `PATH`
(`npm install --global supabase@3.1.0` or the CI action below) or via `SUPABASE_CLI=/path/to/supabase`.
When the binary is missing, the verification script falls back to `npx --yes supabase@3.1.0`.

```bash
npx --yes supabase@3.1.0 start
npx --yes supabase@3.1.0 db reset
npm run test:e2e:generate
bash scripts/verify-local-supabase.sh   # exits non-zero unless the target is an unlinked local stack
npx --yes supabase@3.1.0 test db
bash scripts/run-pgtap-negative-controls.sh   # RLS-off and INSERT-revoked controls, then restores
npx --yes supabase@3.1.0 stop --no-backup
```

`supabase start` prints local-only endpoints (`http://127.0.0.1:54321`,
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`) and local default keys. Treat the
database as disposable; `supabase stop --no-backup` discards it.

## Reading the output

- `Result: PASS` with `Files=1, Tests=7` means all seven assertions passed and the preflight did
  not raise.
- `RLSpect preflight failed: …` with `Result: FAIL` means the database did not meet the runtime
  precondition (missing table, wrong relkind, RLS disabled, missing privilege). Fix the schema
  or grants; do not remove the preflight.
- A `not ok` line names the scenario and shows `have`/`want`. A failure means the observed access
  disagreed with the authored expectation. Investigate the policy or fixture; do not edit the
  expected outcome to force a pass.
- `throws_ok` with `42501` and the exact `new row violates row-level security policy for table
  "<name>"` message is the expected SQLSTATE and wording for an RLS `WITH CHECK` violation.
- The transaction is rolled back whether assertions pass or fail. A failed run leaves no fixture
  behind.

## CI

`.github/workflows/pgtap-e2e.yml` runs on Ubuntu and:

1. installs from the lockfile and generates the pack with `npm run test:e2e:generate`,
2. fails if `git diff --exit-code -- supabase/tests` shows drift,
3. installs Supabase CLI `3.1.0` with `supabase/setup-cli@v1` and reports `supabase --version`,
4. starts the local stack and applies migrations with `supabase db reset`,
5. runs `scripts/verify-local-supabase.sh` to confirm the CLI is unlinked and the resolved
   target is `127.0.0.1`,
6. runs `supabase test db`, teeing the output to `pgtap-output/pgtap-test-db.txt`,
7. runs `scripts/run-pgtap-negative-controls.sh` (RLS disabled, then INSERT revoked, each
   restored with `supabase db reset`), teeing the output to
   `pgtap-output/pgtap-negative-controls.txt`,
8. stops the stack with `if: always()` and uploads `pgtap-output/` as an artifact.

## Scenarios that cannot be generated safely

The generator refuses scenarios it cannot prove from static text and lists each refusal with a
stable code. The full table lives in [PGTAP_EXPORT.md](PGTAP_EXPORT.md#eligibility-rules). The
ones most likely to appear in practice:

| Code | Why the harness cannot test it |
| --- | --- |
| `privileged-role` | `service_role` bypasses RLS; a pass there proves nothing about RLS |
| `anon-grants-unknown` | Anonymous grants are not in the static import, so a denial cannot be attributed to RLS |
| `owner-not-provable` / `owner-column-ambiguous` | The owner comparison is not provably `column = auth.uid()` |
| `restrictive-policy` | A restrictive policy could deny an expected-allow case |
| `deny-not-provable` | An applicable policy is not an owner comparison, so a cross-user fixture proves nothing |
| `delete-allow-unsupported` | A permitted delete would remove a fixture other assertions rely on |
| `columns-incomplete` / `fixture-column-unknown` / `foreign-key-unknown` | Fixtures cannot be built safely |

Excluded scenarios stay visible in the pack README. They are never counted as passes, and the
harness script fails if any of its seven intended cases is excluded.

## Known limitations

- One table, one owner column, four permissive policies. Policies using joins, subqueries,
  custom claims, roles other than `authenticated`, restrictive policies, triggers, or
  column-level privileges are outside the tested shapes.
- Static import cannot prove grants. The harness migration grants privileges explicitly;
  other projects must provide equivalent grants themselves.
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
