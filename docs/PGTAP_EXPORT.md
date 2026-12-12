# pgTAP test pack export

Status: static export only. RLSpect Studio generates text files; it does not run them.

This document describes the pgTAP pack export added after the static SQL import phase. It
documents the verified tool versions, the local workflow the generated files target, and the
conditions under which a scenario is refused.

## Verified versions and references

Documentation and package metadata were checked on **2026-11-17**.

| Component | Version used in generated headers | Role |
| --- | --- | --- |
| Supabase CLI | `3.1.0` | Runs `supabase test db` against the local stack |
| pgTAP | `1.3.3` | SQL assertion framework installed by the local Supabase stack |

References used for the transaction and identity pattern:

- Supabase local testing overview: <https://supabase.com/docs/guides/local-development/testing/overview>
- pgTAP documentation: <https://pgtap.org/>
- `supabase test db` command reference in the local development testing documentation

The generated file uses `begin;`, `select plan(n);`, `select * from finish();` and `rollback;`.
Each test file is executed by the local runner inside its own transaction.

## What the export produces

For a suite of scenarios the export produces up to two files:

- `supabase/tests/<suite>-<project>_rls_test.sql`
- `supabase/tests/<suite>-<project>_README.md`

The SQL file always starts with a header stating that it is **UNEXECUTED**, the generating
project and suite, the source scenario count, and the verified tool versions. The README repeats
the warning and documents prerequisites, test identities, fixture setup, expected results,
exclusions, cleanup and rollback.

The preview and downloads are local. No file is uploaded from RLSpect Studio.

## Eligibility rules

A scenario is generated only when all required facts can be proven from the imported inventory:

1. The project has an imported static inventory (`version: 2`) and the table is defined in the
   supplied files.
2. The table declares a complete column list (`columnsComplete`), primary key, and column
   metadata parsed from `CREATE TABLE` / `ALTER TABLE` (including combined `ALTER TABLE`
   action lists, which are parsed fully or marked incomplete as a whole).
3. Row-level security is explicitly **enabled** for the table in the supplied migration files.
4. The table has exactly one primary-key column and its type is UUID. Composite or non-UUID keys
   are refused.
5. The acting identity is a fixed authenticated identity with a deterministic UUID, or `anon`
   for a **deny** check. `service_role` is never used to claim an RLS result, and permitted
   `anon` checks are refused (`anon-allow-unsupported`). Anon deny checks only consider
   policies `TO anon` or `TO PUBLIC`; each must be an owner comparison (null for anon) or the
   check is `deny-not-provable`.
6. The owner column is provable from a permissive policy of the form
   `<owner> = auth.uid()` (or the reversed form) that applies to the scenario operation.
   `(select auth.uid())`, pg_dump's `"auth"."uid"()` / `( SELECT "auth"."uid"() AS "uid")` and
   quoted or table-qualified owner columns are recognised. For INSERT and UPDATE the new-row
   check is `WITH CHECK`, or `USING` when the policy has no `WITH CHECK` (PostgreSQL's
   fallback).
7. Every required fixture column has a deterministic value the generator knows how to write:
   UUID, boolean, numeric, text, json/jsonb, timestamp/date/time, interval, or a supported
   `auth.users` reference. Text fixtures (`'fixture'`) are cut to a declared `varchar(n)` /
   `char(n)` length; array columns are refused. CHECK, UNIQUE and exclusion constraints are not
   parsed, so a fixture that violates one makes the file error (a failure, never a pass); the
   generated README says so.
8. The table has no unknown foreign keys outside `auth.users`, no restrictive policies affecting
   the operation, no mixed owner columns across policy operations, and every applicable UPDATE
   policy's new-row check is the same owner comparison.
   Allow INSERT/UPDATE/DELETE also needs a permissive owner SELECT policy on the same column and
   no RESTRICTIVE SELECT policy, because `RETURNING` and `WHERE` are checked against SELECT
   policies (`select-visibility-unproven` otherwise).
9. Allow DELETE runs inside a PL/pgSQL block with an `EXCEPTION` clause (a subtransaction): the
   DELETE must affect exactly one row, then a sentinel `P0001` exception rolls it back so later
   assertions still see the fixture. Only that sentinel message is swallowed; any other error
   (including a wrong row count) fails the `lives_ok`.
10. The scenario belongs to the **selected** project and suite. A scenario from another project
    or suite is excluded with `foreign-scenario`; it is never emitted under this pack's
    provenance and never appears in its `scenarioIds`.

Scenarios that fail any check remain visible in the export table with the label **Cannot generate
safely**, a human-readable reason, and a stable code:

| Code | Meaning |
| --- | --- |
| `project-not-imported` | The project has no static inventory. |
| `inventory-outdated` | The stored inventory predates the metadata required for fixtures. |
| `table-not-imported` | The scenario table is absent from the inventory. |
| `columns-incomplete` | The table definition or a required column could not be parsed completely. |
| `rls-not-enabled` | No explicit `ENABLE ROW LEVEL SECURITY` was found. |
| `primary-key-unsupported` | The table lacks a single UUID primary key, or the owner column is the primary key and the pack already holds a row for the acting user (a permitted INSERT would fail on the key, not on RLS). |
| `owner-not-provable` | No permissive policy proves the owner column from `auth.uid()`. |
| `owner-column-ambiguous` | Policies for this operation use different owner columns. |
| `restrictive-policy` | A restrictive policy could change the outcome and cannot be modelled safely. |
| `deny-not-provable` | The imported policy set cannot prove the deny path for this operation. |
| `foreign-key-unknown` | A fixture column references a table the generator cannot populate safely. |
| `fixture-column-unknown` | A required column has no deterministic fixture value. |
| `identity-uuid-unknown` | The identity has no fixed test UUID. |
| `privileged-role` | The scenario uses a role that bypasses RLS. |
| `anon-allow-unsupported` | The scenario expects a permitted `anon` operation; only anon denies are generated. |
| `select-visibility-unproven` | An allow INSERT/UPDATE/DELETE reads the row, but no owner SELECT policy proves it is visible. |
| `foreign-scenario` | The scenario belongs to another project or suite and cannot be emitted under the selected pack's provenance. |

`table-not-imported` is also used when a dotted name matches more than one table
(`"a"."b.c"` vs `"a.b"."c"`); the generator never picks one.

## Transaction and identity pattern

The generated file follows this shape:

```sql
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

-- runtime preflight: not pgTAP assertions, plan unchanged
do $rls_preflight$
declare v_oid oid; v_kind "char"; v_rls boolean;
begin
  select c.oid, c.relkind, c.relrowsecurity into v_oid, v_kind, v_rls
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'orders';
  if v_oid is null then
    raise exception 'RLSpect preflight failed: relation %.% does not exist in this database.', 'public', 'orders';
  end if;
  if v_kind::text not in ('r', 'p') then
    raise exception 'RLSpect preflight failed: %.% is not an ordinary or partitioned table (relkind %).', 'public', 'orders', v_kind;
  end if;
  if not v_rls then
    raise exception 'RLSpect preflight failed: row level security is disabled on %.%.', 'public', 'orders';
  end if;
  -- INSERT privilege checks (schema USAGE, column INSERT, sequences) follow here
end
$rls_preflight$;

-- fixture users and rows inserted as the privileged local test role
insert into auth.users (id) values ('…') on conflict (id) do nothing;
insert into public.orders (id, customer_id) values ('…', '…');

set local role authenticated;
set local request.jwt.claim.sub = '<fixed UUID>';
-- assertions for this identity
reset role;
reset request.jwt.claim.sub;

-- next identity blocks …

select * from finish();
rollback;
```

- Role and JWT claim are set with `set local` inside the transaction and cleared after each
  identity block.
- Cross-user deny fixtures are owned by the other configured authenticated identity (a fixed
  UUID), so each deny check compares two different users. The synthetic fixture owner is only a
  fallback for identities without a configured counterpart.
- Every deny assertion is a **cross-user deny** or an **anonymous deny** and says so in its
  description. An anon block runs `reset request.jwt.claim.sub; set local role anon;`, so
  `auth.uid()` is null. A missing anon GRANT raises `permission denied for table ...`, which
  errors or fails the assertion; it never passes.
- Assertions use `results_eq`, `is_empty`, `throws_ok(..., '42501', 'new row violates
  row-level security policy for table "<table>"', ...)` (a denied INSERT, without `RETURNING`;
  the exact message rules out a missing GRANT, which shares SQLSTATE `42501`), and, for a
  permitted UPDATE, one `lives_ok` around a `DO` block that checks the owner row is updated
  and that moving it to another user (ownership hijack) raises that RLS error, and, for a
  permitted DELETE, one `lives_ok` around a `DO` block that deletes exactly the owner row and
  rolls it back with a sentinel exception. A denied UPDATE or DELETE is one `lives_ok` around a
  `DO` block that runs the write and raises if `row_count <> 0`; that error escapes to
  `lives_ok`, whose subtransaction undoes the write, so a wrongly successful denied write can
  never empty or change the fixture row for later assertions. Each scenario
  maps to exactly one assertion, so `plan()` equals the number of generated scenarios.
- When the owner column is the primary key (the `profiles` pattern, `id = auth.uid()`), the
  fixture row id is the owner's UUID, so every assertion targets the row that was inserted; one
  row per user per table.
- After the fixture inserts, a setup `DO` block (not an assertion) raises unless every targeted
  fixture row exists, aborting the file before any role switch. A deny check therefore can
  never pass because its target row is missing.
- Description wording: every deny assertion description contains `denied` (matches
  `/den(?:y|ied)/i`); no allow description contains `deny` or `denied`. Tooling that finds deny
  assertions by text (the RLS-disabled mutation run) relies on this; it is unit-tested.
- Every `auth.users` id the SQL references (identities, fixture owners, `auth.users`
  foreign-key fixtures and the hijack target) is inserted in the fixture block.
- Before any fixture, one runtime preflight `do` block per tested table (not an assertion, so the
  plan is unchanged) aborts the file when the table is missing, has RLS disabled, the
  `authenticated` role can bypass RLS or effectively owns the table without `FORCE`, a
  user-defined trigger or rewrite rule could mask results, or required INSERT, schema or
  sequence privileges are missing. See the pack README's "Runtime preflight" section.
- Fixture identifiers are derived deterministically from the scenario and table names, so the
  same inputs produce the same file.
- Dollar-quoted SQL bodies use a collision-free `$pgtap$` tag.
- No password, connection string, project URL, API key, or service-role key is emitted.

## Runtime preflight

Immediately after `select plan(n)` and before any fixture or assertion, the pack emits one
dollar-quoted `do` block per distinct table referenced by the assertions. The delimiter is
derived from the whole block body, so an imported identifier that contains the preferred
`$rls_preflight$` tag cannot terminate the block. It fails SQL
execution with `RLSpect preflight failed: …` when:

- the relation does not exist in the expected schema;
- its `pg_class.relkind` is not `r` (ordinary table) or `p` (partitioned table);
- `pg_class.relrowsecurity` is false — the catalog flag is checked directly, never
  `row_security_active()`;
- role `authenticated` does not exist, is `rolsuper` or `rolbypassrls`, or effectively owns
  the table through `pg_has_role(..., 'MEMBER')` while `pg_class.relforcerowsecurity` is
  false;
- the table or any descendant partition has an enabled user-defined trigger
  (`pg_trigger.tgisinternal = false`, `tgenabled <> 'D'`), found by recursively walking
  `pg_inherits`, or a user-defined rewrite rule in `pg_rewrite` other than `_RETURN`;
  these behaviours are not modelled and could mask the tested operation;
- a table with INSERT assertions is not reachable by the acting role: schema `USAGE`, column
  `INSERT` on every inserted column, and `USAGE` on any sequence that provides a default for
  a column the pack does not write explicitly.

A preflight failure aborts the file before fixtures run, so a disabled policy, a revoked
grant, a bypassing role, an effective owner or an unmodelled rewrite cannot produce a green
assertion by accident. The block adds no pgTAP assertions and does not change the plan. It
proves the runtime *setting*, not the correctness of the policy for every row: the assertions
still carry that evidence. The trigger/rule exclusion is deliberately conservative; a schema
that relies on trigger-based enforcement is refused instead of being assumed safe.

The exact denial message above was verified against the pinned local stack (Supabase CLI
3.1.0, PostgreSQL 17.11, pgTAP 1.3.3) by the positive E2E run; the negative controls prove
that disabling RLS, revoking INSERT, granting `BYPASSRLS`, transferring effective ownership,
adding a BEFORE DELETE trigger or adding a rewrite rule makes the same pack fail for those
reasons.

## Local workflow

Prerequisites:

- Docker running locally.
- Supabase CLI `3.1.0` (or a newer version you have verified) on `PATH`.
- A disposable local Supabase project. Do not point this workflow at a hosted project.
- Your migrations applied to the local database.

```bash
supabase start
supabase db reset          # applies migrations to the local development database
# save the generated files under supabase/tests/
supabase test db
```

`supabase test db` discovers `supabase/tests/*.sql`, runs each file inside a transaction, and
rolls the transaction back. The generated files are named to sit in that directory.

The export never runs this command, never opens a connection, and never records output. There is
no `--remote`, hosted URL, or production path in this phase.

## Recording actual results

Generated SQL is not evidence until you run it. Suggested process:

1. Run `supabase test db` locally and copy the console output.
2. Keep that output next to the generated files, for example in a review note or CI artifact.
3. If a check fails, investigate the policy and fixture assumptions; do not edit the generated
   expected outcome to force a pass.
4. Keep simulated demo runs and pgTAP output separate. Demo runs carry
   `executionMode: demo-simulation` and provenance stating that no database was contacted. pgTAP
   output is not imported as a demo run in this phase.

## Security boundaries

- `service_role` bypasses RLS and is never used to claim that an RLS test passed. Scenarios using
  it are excluded as privileged context.
- `anon` grants are not inferred from static files, so anonymous access scenarios are excluded
  unless grants become known in a future phase.
- Identity is set from a deterministic UUID supplied by the test, not from user-editable metadata
  or an untrusted JWT payload.
- Test users and fixture rows live only inside the transaction. Existing rows are never updated or
  deleted; auth user inserts use `on conflict (id) do nothing`.
- The generator emits no `commit`, `truncate`, `drop table`, credential, or secret.

## Known limitations

- Static inventory cannot prove grants, column privileges, triggers, defaults, constraints, or
  application-level authorization.
- The runtime preflight rejects any enabled user-defined trigger and any user-defined rewrite
  rule other than `_RETURN`. This conservatively excludes schemas that enforce access through
  triggers or rules; that is intentional until those behaviours can be modelled.
- The preflight checks the runtime conditions it can read from the catalogs. It does not
  certify that the policies express the intended security model, that all tables are covered,
  or that the execution target was honest.
- Policies that depend on custom claims, joins, subqueries beyond the supported owner pattern, or
  roles other than `authenticated` and `anon` are refused rather than guessed.
- A generated package passing locally does not certify that a deployed project is configured the
  same way.
- The export is not a test runner, scheduler, or evidence store.

## Verification evidence

Checked on **2026-11-17** in this repository:

- `npm test`: 177 tests passed, including SQL generation, escaping, role/JWT setup, unsupported
  schemas, determinism, absence of secrets, cleanup/rollback assertions, the runtime preflight
  (effective role, ownership, triggers and rewrite rules), the exact denied-INSERT message,
  foreign-scenario exclusion and combined `ALTER TABLE` parsing.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `supabase test db` (Supabase CLI 3.1.0, PostgreSQL 17.11, pgTAP 1.3.3) against a disposable
  local stack: `Files=1, Tests=7`, `Result: PASS`. All seven ownership cases (A–G) passed,
  including case D, which proves the pinned local stack emits exactly
  `new row violates row-level security policy for table "tasks"` for the denied INSERT.
- `scripts/run-pgtap-negative-controls.sh`, run locally against the same stack with
  `RLSPECT_ALLOW_DISPOSABLE_RESET=1`: RLS disabled, INSERT revoked, `authenticated` granted
  `BYPASSRLS`, `authenticated` made effective owner without forced RLS, a BEFORE DELETE
  trigger returning `null`, and a user-defined rewrite rule each made the pack abort before
  fixtures with its specific `RLSpect preflight failed:` diagnostic; every control exited
  non-zero, and `supabase db reset` restored `Files=1, Tests=7`, `Result: PASS`. The script
  also refuses to run without the opt-in and resolves the exact project container/port.
- `.github/workflows/pgtap-e2e.yml` repeats the positive run and all six negative controls on
  GitHub-hosted Ubuntu runners.

The application still never runs the pack. See
[docs/PGTAP_INTEGRATION_TESTING.md](PGTAP_INTEGRATION_TESTING.md) for the harness architecture,
the generated file, and the recorded output.
