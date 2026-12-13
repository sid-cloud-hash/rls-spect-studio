# pgTAP test pack — E2E tasks / E2E task isolation

> **UNEXECUTED.** This file was generated statically from imported migration text and
> scenarios. RLSpect Studio has not contacted a database, has not run these tests, and
> has not recorded any pgTAP output. Do not treat this pack as evidence until you run it
> locally and record the actual result.

## Versions and supported local workflow

- Generated against **Supabase CLI 3.1.0** (npm package `supabase`) and **pgTAP 1.3.3**.
- Documentation checked on 2026-11-17.
- Default and only target: a **local Supabase development database** started by `supabase start`.
- Apply the imported migrations locally (for example `supabase db reset`), then run `supabase test db`.
- `supabase test db` discovers `supabase/tests/*.sql` and runs each file in its own transaction that is rolled back.
- Do **not** point this pack at production, a hosted project, or a `--remote` target.

## Prerequisites

1. Docker and the Supabase CLI are installed locally.
2. The local database schema matches the migration files named in this pack.
3. The `authenticated` role (and `anon`, for anon checks) has the table privileges
   required by the scenarios (SELECT, INSERT, UPDATE, DELETE). Missing grants abort the
   runtime preflight or make tests fail; they never make a denied check pass: a denied
   INSERT must raise SQLSTATE `42501` **and** PostgreSQL's exact row-level security
   message (`new row violates row-level security policy for table "<table>"`), which a
   missing GRANT (`permission denied for table ...`) does not produce. Run with English
   server messages (the Supabase default). This pack does not grant privileges.
4. The test runner connects as a role that can insert into `auth.users` and bypass RLS
   for fixture setup. The default `postgres` role used by `supabase test db` does this.

## Runtime preflight

Before any fixture or assertion, the SQL runs one dollar-quoted `do` block per table
referenced by the assertions. The delimiter is derived from the complete block body, so an
imported identifier can never terminate the block. It aborts the file with
`RLSpect preflight failed: …` when the
table is missing from its schema, is not an ordinary or partitioned table, has row-level
security disabled (read from `pg_class.relrowsecurity`), or — for tables with INSERT checks —
when `authenticated` lacks schema `USAGE`, column `INSERT`, or a required sequence `USAGE`.
It also aborts when `authenticated` does not exist, is `SUPERUSER` or `BYPASSRLS`, or
effectively owns the table (including through role membership) without
`relforcerowsecurity = true`. A table with an enabled user-defined trigger or a user-defined
rewrite rule other than `_RETURN` is rejected before fixtures because those behaviors are not
modelled and could mask row-level security results; triggers are checked on the table and on
every descendant partition, while internal triggers are ignored. The block
is not a pgTAP assertion and does not change the plan. A failure means the database does not
match the assumptions in this pack; fix the schema or grants rather than removing the
preflight. The preflight checks these conditions but does not certify the whole RLS design,
and the target remains self-declared by the run output.

## Provenance

- Project: E2E tasks (`proj-e2e-tasks`)
- Suite: E2E task isolation (`suite-e2e-tasks`)
- Inventory imported at: 2026-11-17T00:00:00.000Z
- Source files: `20261117090000_tasks_e2e.sql`, `20261117200000_events_partitioned_e2e.sql`
- Scenario IDs: `e2e-case-a`, `e2e-case-b`, `e2e-case-c`, `e2e-case-d`, `e2e-case-e`, `e2e-case-f`, `e2e-case-g`, `e2e-case-h`, `e2e-case-i`, `e2e-case-j`, `e2e-case-k`
- Generated assertions: 11

## Test identities

The tests use the JWT subject claim, not user-editable metadata. Each authenticated block
sets `role` and `request.jwt.claim.sub` inside the transaction, then resets both. An
anonymous block resets the subject claim and runs `set local role anon`, so
`auth.uid()` is null.

| Identity | JWT `sub` | Notes |
| --- | --- | --- |
| User A · Ana Ruiz (`user-a`) | `8f2a0000-0000-4000-8000-0000000000a1` | Signed in as customer 8f2a… and owns the demo records. |
| User B · Ben Ito (`user-b`) | `51c90000-0000-4000-8000-0000000000b1` | Signed in as customer 51c9… and must not see Ana’s rows. |
| Anon visitor (`anon`) | none (role `anon`, subject claim cleared) | No JWT. Only explicitly public policy paths should respond. |

`anon` and `service_role` are never used to claim a permitted RLS result:
- `anon` checks are generated only as **deny** checks. A denied SELECT must return no
  fixture row, a denied UPDATE or DELETE must affect no row, and a denied INSERT must raise
  the exact row-level security message. If `anon` lacks the table GRANT, PostgreSQL raises
  `permission denied for table ...` and the assertion errors or fails — never a pass.
  Permitted (allow) `anon` checks are excluded.
- `service_role` bypasses RLS (BYPASSRLS), so any check under that role is excluded as
  not applicable rather than reported as a pass.

## Fixtures

Fixtures run before the role switches and are removed by the final `rollback`.

Auth users created in the transaction:
- `51c90000-0000-4000-8000-0000000000b1` (user-b) — pgtap-user-b@example.invalid
- `8f2a0000-0000-4000-8000-0000000000a1` (user-a) — pgtap-user-a@example.invalid

Fixture rows inserted:
- tasks: id `4637c8a6-6e4d-474a-86f4-d76376c4d717`, owner `8f2a0000-0000-4000-8000-0000000000a1` — one deterministic isolated row.

Fixture values are placeholders: `'fixture'` (cut to the declared `varchar(n)` /
`char(n)` length), `1`, `false`, `now()`, `'{}'` and deterministic UUIDs. CHECK,
UNIQUE and exclusion constraints, domains and triggers are not read from the import; a
fixture that violates one makes the file error, which is a failure, never a pass.

All fixture IDs are deterministic for this scenario set. Existing rows are not updated or
deleted. `auth.users` inserts use `on conflict (id) do nothing` so a local user with the
same ID is left untouched.

## Expected results

Every **deny** check is a **cross-user deny** or an **anonymous deny**: the fixture row (or
inserted row) belongs to a different user than the acting identity, or the acting role is
`anon` with no JWT subject, so it proves isolation only — not that the acting user is
denied on their own rows.

A permitted INSERT, UPDATE or DELETE reads the row (`RETURNING` / `WHERE`), which
PostgreSQL also checks against SELECT policies, so those checks are generated only when an
owner SELECT policy is present. A permitted UPDATE also asserts that moving the row to
another user (an ownership change) is rejected by WITH CHECK (or by USING when the policy
has no WITH CHECK). A permitted DELETE must remove exactly the owner row inside a PL/pgSQL
block; a sentinel exception then rolls the delete back so later assertions still see the
fixture, and any other error fails the check. A denied UPDATE or DELETE must affect zero rows;
a write that wrongly succeeds raises, fails the check and is rolled back with it. Setup aborts
the file unless every targeted fixture row exists, so a deny check never passes on a missing row.

| Scenario | Table | Operation | Test identity | Expected |
| --- | --- | --- | --- | --- |
| e2e-case-a | tasks | SELECT | user-a | allow |
| e2e-case-b | tasks | SELECT | user-b | deny |
| e2e-case-c | tasks | INSERT | user-a | allow |
| e2e-case-d | tasks | INSERT | user-b | deny |
| e2e-case-e | tasks | UPDATE | user-a | allow |
| e2e-case-f | tasks | UPDATE | user-b | deny |
| e2e-case-g | tasks | DELETE | user-b | deny |
| e2e-case-h | tasks | SELECT | anon | deny |
| e2e-case-i | tasks | INSERT | anon | deny |
| e2e-case-j | tasks | DELETE | user-a | allow |
| e2e-case-k | events | INSERT | user-a | allow |

## Cannot generate safely

These scenarios were not emitted. The reason is shown verbatim instead of guessing at a
test that could pass for the wrong reason.

_None._

## Cleanup and rollback

- The file starts with `begin;` and ends with `rollback;`. Right after `begin;` it sets
  `standard_conforming_strings` on for the transaction, so quoted values read exactly as written.
- Any fixture rows, JWT settings, and row changes (including denied DELETE attempts) are
  discarded with the transaction.
- The generated SQL contains no `commit`, `truncate`, `drop table`, or fixture cleanup
  against customer rows.
- If an assertion fails, pgTAP still executes `rollback`; no fixture persists.

## What these tests do not prove

- Table or function grants beyond the INSERT privileges checked by the preflight, triggers,
  defaults, constraints, or application-level authorization.
- Policies that depend on custom claims, roles other than `authenticated` and `anon`, joins, or
  functions are not modelled and are excluded rather than guessed.
- Permitted anonymous access, service-role access, and any hosted or production environment.
- A passing local run does not prove production is configured the same way.

## Recording actual output

Run `supabase test db` locally and keep the pgTAP output with the pull request or audit
record. This export is still labelled **UNEXECUTED** until real output is recorded; no
pgTAP output is imported automatically in this phase.

## Run

```bash
supabase start
supabase db reset
supabase test db
```
