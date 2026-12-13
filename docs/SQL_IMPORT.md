# SQL migration import — static policy inventory

Implementation reference for the Phase 2 import flow (`feat/sql-policy-import`).

## Scope and safety boundary

The import parses the **text** of PostgreSQL / Supabase `.sql` migration files that the user
selects in the browser. It never:

- connects to a database, Supabase project or network service;
- executes, evaluates or applies the imported SQL;
- persists the raw file contents;
- turns parsed metadata into a "verified", "safe" or "vulnerable" verdict.

Everything shown in the inventory is **STATIC IMPORT** metadata. Policies displayed as
`RLS enabled` were enabled by a statement *in the supplied files*; that is not a runtime
observation. Runtime outcomes only exist in the separately labelled DEMO simulation, which
continues to run on the built-in demo data.

## Parser decision

The parsing layer is project code (`src/lib/sql/tokenize.ts` + `src/lib/sqlImport.ts`) with no
new runtime dependency. Options inspected before choosing:

| Option | Licence | Approx. size | Grammar finding | Decision |
| --- | --- | --- | --- | --- |
| `sql-parser-cst` 0.44.1 | GPL-2.0-or-later | 6.96 MB unpacked | Active; broad SQL CST | Rejected: copyleft licence is incompatible with this repo's MIT-style distribution intent |
| `pgsql-ast-parser` 12.0.2 | MIT | 1.72 MB unpacked | No `CREATE POLICY` / RLS grammar in the package | Rejected: cannot parse the statements this feature exists for |
| `node-sql-parser` 5.4.0 | Apache-2.0 | 92.37 MB unpacked | No policy / RLS grammar | Rejected: missing grammar and excessive size |
| `libpg-query` 18.2.4 | MIT | ~1.7 MB WASM + wrapper | Official PostgreSQL grammar; browser usage documented | Deferred: overkill for a read-only metadata subset, and adds WASM build complexity |
| Custom tokenizer + conservative parser | project code | negligible | Documented subset, explicit unsupported errors | Selected |

Why the custom parser is acceptable here: the required grammar is a small, closed subset
(`CREATE TABLE`, RLS toggles, policy statements). A full SQL parser would still be wrapped in a
whitelist, and every rejected library either lacks the policy grammar, is copyleft, or is far
larger than the feature needs. The trade-off is a deliberately narrow parser: anything outside the
documented subset is reported as **needs review**, never guessed.

No `eval`, `new Function`, shell invocation or SQL execution is used anywhere in the pipeline.

## Pipeline

1. **File selection** — browser `File` objects only. Extension, per-file size, file count, total
   size and duplicate file names are validated before any text is read.
2. **Local read** — `file.text()`; binary content (NUL bytes) and empty files are rejected.
3. **Statement splitting** — `splitSqlStatements(file, text)` produces statements with their
   starting line. It skips `--` line comments and nested `/* */` block comments, respects
   `'string'` literals (including `E''` backslash escapes), `"quoted identifiers"` (with `""`
   unescaping) and `$tag$ ... $tag$` dollar quoting. A `$` that continues an identifier
   (`a$b$`) never opens a dollar quote, and SQL-standard `BEGIN ATOMIC ... END` bodies of
   `CREATE [OR REPLACE] FUNCTION|PROCEDURE` stay one statement (psql's BEGIN/CASE/END depth
   heuristic). Unterminated constructs are reported as warnings; the remainder of the file is
   never silently accepted. The splitter and tokenizer are linear scans (no backtracking regex
   on file text).
4. **Statement parsing** — a whitelist parser reads only supported DDL, recording a
   `SourceLocation { file, line, statement }` for every observation.
5. **Normalization** — the result is an `ImportedInventory` (version 2) containing file metadata,
   tables, policy change events, a statement log (`kind`, `status`, `summary` — no statement
   text) and warnings.
6. **Persistence** — the inventory becomes project metadata in the local store. Raw files are
   dropped when the component unmounts.

## Supported grammar

Supported and inventoried:

- `CREATE [UNLOGGED|TEMP|TEMPORARY] TABLE [IF NOT EXISTS] [schema.]name ( ... )`
  - Column names may be quoted identifiers; column types are kept as written (single-value type
    arrays such as `text[]` or `varchar(80)` are preserved).
  - Table-level constraints (`CONSTRAINT`, `PRIMARY KEY`, `UNIQUE`, `CHECK`, `FOREIGN KEY`,
    `EXCLUDE`, `LIKE`) are skipped for column extraction.
- `ALTER TABLE [IF EXISTS] [ONLY] [schema.]name action [, action ...]` where every action is one of:
  - `ENABLE ROW LEVEL SECURITY` / `DISABLE ROW LEVEL SECURITY`
  - `FORCE ROW LEVEL SECURITY` / `NO FORCE ROW LEVEL SECURITY` — stored as the table's optional
    `forced` flag (inventories saved before this field existed simply lack it and read as not
    forced; no version bump). FORCE only affects the table owner, so it does not change the
    `rls` state or test generation.
  - `OWNER TO role` — a no-op for columns and policies (pg_dump emits it for every table).
  - `ADD [COLUMN] [IF NOT EXISTS] column type [constraints]`, `ADD [CONSTRAINT name] PRIMARY KEY (...)`,
    `ADD [CONSTRAINT name] FOREIGN KEY (...) REFERENCES ...`
  - `ALTER [COLUMN] column SET|DROP NOT NULL`, `ALTER [COLUMN] column SET|DROP DEFAULT`

  Actions in one statement are applied together (`ADD COLUMN x int, ENABLE ROW LEVEL SECURITY`
  keeps `x`). Any other action marks the statement `unsupported` and the table's column metadata
  incomplete (`columnsComplete: false`).
- `DROP TABLE [IF EXISTS] [schema.]name [, ...] [CASCADE|RESTRICT]` — removes the table and its
  policies from the inventory and records a `dropped` event for each policy; a later
  `CREATE TABLE` with the same name is a fresh table, not a duplicate. A missing table without
  `IF EXISTS` is a warning.
- `CREATE POLICY name ON [schema.]table`
  `[AS PERMISSIVE|RESTRICTIVE]`
  `[FOR ALL|SELECT|INSERT|UPDATE|DELETE]`
  `[TO role[, role...] | TO PUBLIC]`
  `[USING (expression)]`
  `[WITH CHECK (expression)]`
  - Roles may be quoted identifiers; `USING` / `WITH CHECK` expressions are captured between
    balanced parentheses, so semicolons inside them are safe.
  - `command` / `permissive` / `roles` follow PostgreSQL defaults when omitted (`ALL`,
    `PERMISSIVE`, `PUBLIC`); the UI shows the effective value, and expressions stay `null` when no
    `USING` / `WITH CHECK` was written.
  - Creating a policy with a name that already exists on the same table keeps the latest definition
    and emits a warning.
- `ALTER POLICY name ON [schema.]table [TO role...] [USING (expr)] [WITH CHECK (expr)] [RENAME TO new_name]`
  - Missing target policy → warning. `RENAME TO` moves the policy name and records a `renamed` event.
- `DROP POLICY [IF EXISTS] name ON [schema.]table`
  - Missing target → warning (unless `IF EXISTS`). The policy is removed from the table and the
    drop is recorded in the change history.
- `BEGIN`, `COMMIT`, `ROLLBACK` — recorded as parsed no-ops.
- `SET [LOCAL|SESSION] search_path {TO|=} a, b`, `SET search_path TO DEFAULT`,
  `RESET search_path` and `SELECT [pg_catalog.]set_config('search_path', '<literal>', ...)` —
  tracked per file in statement order (reset to `public` at the start of each file).
  Unqualified table names in `CREATE/ALTER/DROP TABLE` and `CREATE/ALTER/DROP POLICY ... ON`
  resolve to the first path entry other than `"$user"`, `pg_catalog` and `pg_temp`; an empty
  path falls back to `public`. Lookups use only that first schema (PostgreSQL would search
  every path entry), so a table that lives in a later path schema shows up as a missing-table
  warning rather than a guess. A non-literal value (for example `set_config('search_path',
  current_setting(...), ...)`) is a `needs review` warning and the previous schema is kept.
  Unqualified `REFERENCES` targets still resolve to `public`.

Explicitly **unsupported** (each becomes a statement-log entry with status `unsupported` plus a
`file:line ... needs review` warning, and no table/policy is inferred):

- `CREATE INDEX`, `CREATE VIEW`, `CREATE FUNCTION`, `CREATE TRIGGER`, `GRANT` / `REVOKE`,
  `ALTER TABLE ... ENABLE/DISABLE TRIGGER`, `ALTER TABLE ... DROP/RENAME COLUMN`,
  `COMMENT ON`, `DROP SCHEMA`, data statements (`INSERT`/`UPDATE`/`DELETE`),
  `SET` (other than `search_path`), and any statement the whitelist does not recognise.
- `DO` blocks are never executed or modelled. When a `DO` body contains a DDL keyword (`policy`,
  `security`, `alter`, `create`, `drop`, `execute`, `grant`, `revoke`), every inventoried table
  whose name appears in the body is marked `columnsComplete: false` with a `needs review`
  warning, so the inventory and the pgTAP export (`columns-incomplete`) do not over-trust a
  table whose policies or RLS state may be changed by dynamic SQL. Tables the block reaches only
  through fully dynamic names cannot be detected.
- Function bodies inside dollar quotes are recognised as one statement but are not analysed.

Malformed supported statements (missing closing parenthesis, unreadable name, empty column list)
produce `warning` entries with a human-readable summary; they never invent partial tables.

## RLS state: three values

Every table carries `rls: 'enabled' | 'disabled' | 'not-found'`:

- **enabled** — the last RLS toggle for the table was `ENABLE`.
- **disabled** — the last toggle was `DISABLE`.
- **not-found** — no toggle appeared in the supplied files. This is *not* the same as disabled;
  the UI states that a statement may live in a migration that was not supplied.

Ordering follows file order, then statement order, so "last statement wins" matches applying the
migrations in the order given (for example `ENABLE` in `001` followed by `DISABLE` in `002`
yields `disabled`). A policy that targets a table with no `CREATE TABLE` produces a table entry
with `definedInFiles: false` and `rls: 'not-found'`, and contributes to
`stats.incompleteTables` so the inventory can label the migration set as incomplete.

## Coverage hints

`suggestChecks(table)` produces one suggestion per operation (SELECT, INSERT, UPDATE, DELETE).
A policy covers an operation when its `FOR` clause matches or when it is `ALL` / unspecified.
The hints are **suggestions only**, rendered as "Suggested {OPERATION} test" links into the
scenario builder:

- INSERT without a matching policy notes that the table may reject inserts (or rely on a
  `WITH CHECK` on an `ALL` policy elsewhere).
- UPDATE carries the documented caveat: UPDATE also depends on SELECT visibility for the rows the
  statement must read, and `USING` and `WITH CHECK` must be confirmed separately.
- Every panel states that a missing policy is not proof of a vulnerability, and that an existing
  policy is not proof of correctness.

There is no string matching against policy expressions to label anything "vulnerable".

## Static findings (RLS-001 to RLS-008)

`src/lib/staticFindings.ts` runs pure, deterministic rules over the parsed inventory. Findings
are review prompts, never verdicts, and use only declared state:

| Code | Rule | Severity |
| --- | --- | --- |
| RLS-001 | Table defined in the files whose last RLS state is not `enabled`, or any table whose last state is an explicit `DISABLE` | High in `public` when defined in the files, otherwise Medium |
| RLS-002 | Permissive UPDATE/DELETE/ALL policy whose USING is open | High |
| RLS-002 | Permissive UPDATE/ALL policy whose USING is narrowed but WITH CHECK is open | Medium |
| RLS-003 | Permissive INSERT/ALL policy whose WITH CHECK is open, not already reported | High when a column references `auth.users` or the table is `storage.objects`, otherwise Medium |
| RLS-004 | USING or WITH CHECK mentions `user_metadata` or `raw_user_meta_data` | High |
| RLS-005 | Permissive SELECT `USING (true)` for `PUBLIC` or `anon` | Low |
| RLS-006 | RLS enabled with no policies, or with only restrictive policies | Low |
| RLS-007 | Permissive write policy for `PUBLIC` (no `TO`) not already reported | Low |
| RLS-008 | View in `public` without `security_invoker`, or a materialized view in `public` | High when it reads a table with RLS enabled, otherwise Medium |

"Open" means always true (`true`, `1 = 1`, `'true'::boolean`) or only a signed-in check
(`auth.uid() IS NOT NULL`, `(select auth.uid()) IS NOT NULL`, `auth.role() = 'authenticated'`).
Both are matched after trimming, lower-casing and peeling balanced outer parentheses; no regex
runs over policy text. A signed-in-only SELECT is not reported. Policies whose roles are only
`service_role`, `postgres` or `supabase_admin` are skipped because those roles bypass RLS. A
permissive policy is not reported as open when a restrictive policy for the same command (or
ALL) and the same roles has a non-open condition. Tables that are only referenced (not defined
in the files) get no table-level finding unless their RLS is explicitly disabled. Suggested SQL
quotes every identifier and is never executed. `src/lib/clientReport.ts` turns the findings into
a standalone, escaped HTML report; `docs/sample-report/` holds the committed sample built from
`examples/vulnerable-demo/`.

Views are recorded from `CREATE [OR REPLACE] [MATERIALIZED] VIEW` (name, `security_invoker`
option, and tables named after `FROM` or `JOIN`), updated by `ALTER VIEW ... SET
(security_invoker = ...)` and removed by `DROP VIEW`. `GRANT`, `REVOKE`, `COMMENT`, index,
extension, sequence, type, schema and default-privilege statements are counted as parsed and
skipped. psql meta-commands such as `\set` end at the newline and are skipped with a warning.

## Limits

Defined in `SQL_IMPORT_LIMITS` (`src/lib/sqlImport.ts`):

| Limit | Value |
| --- | --- |
| Files per import | 20 |
| Bytes per file | 512 KB |
| Combined bytes | 2 MB |
| Statements per import | 5000 |
| Expression length kept (`USING` / `WITH CHECK`) | 2000 chars (longer text is truncated and flagged per policy) |

Exceeding a limit rejects the whole import with an itemised error list; no partial project is
created.

## Persistence and deletion

- Only normalized metadata is stored, in `localStorage` under `rls-spect-studio:v1` alongside the
  rest of the demo state. `ImportedInventory` contains file names/sizes/statement counts, table and
  column metadata, policy metadata, change events, the statement log and warnings — never the raw
  SQL text. A unit test serialises an imported inventory and asserts the source text does not
  appear.
- Imported projects are ordinary projects with `template: 'imported'`, so they appear in Projects,
  Matrix and the scenario builder, and stay inside the DEMO-labelled workflow for any simulated run.
- **Deleting**: the inventory detail page has a delete action with a confirmation modal. It removes
  the project and every suite, scenario and run referencing it. **Reset** in Settings clears the
  whole local store. Re-importing the same files creates a new project; there is no silent merge or
  versioning.

## Known limitations

- Cross-statement semantics are not modelled: `ALTER TABLE ... RENAME COLUMN`, column defaults,
  constraints, inheritance/partitioning, `GRANT`s, functions and triggers are not evaluated.
- Policy expressions are preserved as text (truncated at the limit) and are not evaluated or
  semantically compared; semantic correctness remains "needs review".
- `ALTER POLICY` with an omitted `TO` / `USING` / `WITH CHECK` leaves the existing value in place,
  but PostgreSQL's actual inheritance/merge semantics for other roles are not modelled.
- `SET ROLE` context inside migrations is ignored; `SECURITY DEFINER` interactions are out of scope.
- Statement splitting assumes standard semicolon-terminated statements. PL/pgSQL bodies are kept
  intact only when dollar-quoted.
- The migration set is treated as complete only for reporting purposes — the UI always reminds the
  user that files may be missing.
- `FORCE ROW LEVEL SECURITY` is kept as a separate `forced` flag rather than folded into
  `enabled`/`disabled`.
- No `.sql` file, inventory or verdict leaves the browser; nothing here is suitable as a security
  certification.

## Verification

- `src/lib/sqlImport.test.ts` covers: comments, quoted/dollar-quoted content, unterminated
  constructs, quoted schema/table/role names, multiple policies with locations, semicolons in
  expressions, ALTER/RENAME/DROP history, combined `ALTER TABLE` action lists (RLS toggle plus
  column changes parsed together, and a fail-closed result when one action is unsupported),
  disabled vs not-found, orphan policy tables, last
  toggle wins, duplicate/incomplete warnings, unsupported and malformed statements, multi-file
  locations, truncation, every documented limit (including duplicate file names), coverage
  suggestions, and absence of raw statement text in the serialised inventory.
- UI verification is performed against the production preview (import example files → preview →
  save → inventory detail → suggested UPDATE check → scenario builder, delete flow, imported
  project page, matrix) with the browser console checked for errors.

## Out of scope

No database connection, authentication, AI calls, network calls or payment integration is added by
this feature. Raw source upload is not persisted, and no policy is ever reported as runtime-tested.
