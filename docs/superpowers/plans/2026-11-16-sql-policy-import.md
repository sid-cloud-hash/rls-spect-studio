# Static SQL Migration Import Implementation Plan

> **For agentic workers:** Execute inline in this session. Steps use checkbox (`- [ ]`) syntax for tracking. No commits unless the owner explicitly requests them.

**Goal:** Let a developer import PostgreSQL/Supabase `.sql` migration files and inspect a conservative, static inventory of tables, RLS enablement and policies, without connecting to or executing anything.

**Architecture:** A zero-dependency tokenizer splits SQL into statements while respecting comments, quoted identifiers, strings and dollar quotes. A conservative statement parser inventories only supported DDL, records source file/line/statement locations, and reports everything else as unsupported. The normalized inventory is stored as project metadata; raw files are never persisted.

**Tech Stack:** React 18, TypeScript 5.7, React Router 6, Vite 5, Vitest 2. No new runtime dependencies.

**Spec:** This plan plus the owner’s phase request. Related baseline: `docs/BASELINE_AUDIT.md`.

## Global Constraints

- Static analysis only: no database connection, SQL execution, uploaded code execution, shell, `eval` or `Function`.
- No Supabase credentials, auth, AI calls or payments.
- Never claim a policy was runtime-tested or is safe/vulnerable based on source text.
- Distinguish RLS `enabled`, `disabled` and `not-found` in the supplied files.
- A migration set may be incomplete; report missing tables/policies as needs review.
- Preserve file name, line and statement index for every supported statement.
- Persist normalized metadata only; do not store raw source files.
- Keep DEMO simulation labels separate from imported static analysis.
- Do not commit, push or merge.

## Parser Decision (2026-11-16)

| Option | Licence | Size | Grammar finding | Decision |
| --- | --- | --- | --- | --- |
| `sql-parser-cst` 0.44.1 | GPL-2.0-or-later | 6.96 MB unpacked | Active; broad SQL CST | Rejected: copyleft licence |
| `pgsql-ast-parser` 12.0.2 | MIT | 1.72 MB unpacked | No `CREATE POLICY`/RLS grammar found in package | Rejected: missing required statements |
| `node-sql-parser` 5.4.0 | Apache-2.0 | 92.37 MB unpacked | No policy/RLS grammar found | Rejected: missing grammar and excessive size |
| `libpg-query` 18.2.4 | MIT | 1.7 MB WASM + wrapper | Official PostgreSQL grammar; browser documented | Deferred: overkill and bundle complexity for this subset |
| Custom tokenizer/parser | project code | negligible | Documented subset, conservative errors | Selected |

No `eval`, `Function`, shell or SQL execution is used by the chosen parser.

## File Structure

- `src/lib/sql/tokenize.ts` — statement splitting, lexical tokens, identifier/location helpers.
- `src/lib/sqlImport.ts` — statement parsers, inventory construction, limits, coverage suggestions.
- `src/lib/sqlImport.test.ts` — comprehensive parser fixtures and inventory tests.
- `src/lib/types.ts` — import/inventory types; project metadata fields.
- `src/state/DemoStore.tsx` — create imported project/suite, delete imported project.
- `src/pages/ImportMigrations.tsx` — file selection, limits, local parse preview, project creation.
- `src/pages/PolicyInventory.tsx` — RLS table inventory, policy expressions, coverage hints, history, delete.
- `src/components/workspace/PolicyCoverage.tsx` — pure coverage/suggestion presentation.
- `src/pages/ScenarioBuilder.tsx` — accept an operation query parameter.
- `src/App.tsx`, `src/components/workspace/AppLayout.tsx` — routes, nav, breadcrumbs.
- `src/styles/workspace.css` — import/inventory styles.
- `src/pages/Docs.tsx`, `docs/SQL_IMPORT.md` — user-facing grammar, privacy and limitations.
- `src/lib/report.ts` — optional imported-schema provenance note.

## Task 1: Tokenizer and statement splitter

**Interfaces produced:**

```ts
export interface SqlStatement { file: string; index: number; line: number; text: string }
export interface SqlToken { kind: 'word'|'identifier'|'string'|'number'|'punct'; value: string; start: number; end: number; line: number }
export function splitSqlStatements(file: string, text: string): { statements: SqlStatement[]; warnings: string[] }
export function tokenizeStatement(text: string, baseLine: number): SqlToken[]
```

- [ ] Write failing tests for comments, nested block comments, quoted identifiers, single-quoted strings, dollar quotes, multiline statements and semicolon handling.
- [ ] Implement a character scanner that tracks line numbers and never splits inside comments/quotes.
- [ ] Implement tokens with unescaped identifier values and case-insensitive word matching at parse time.

## Task 2: Statement parsing and inventory

**Interfaces produced:**

```ts
export function parseMigrationFiles(files: { name: string; size: number; text: string }[]): ParseMigrationResult
export function suggestChecks(table: ImportedTable): PolicySuggestion[]
```

- [ ] Parse `CREATE TABLE`, `ALTER TABLE ... ENABLE/DISABLE ROW LEVEL SECURITY`, `CREATE POLICY`, `ALTER POLICY`, `DROP POLICY`.
- [ ] Capture schema/table, policy name, command, roles, USING, WITH CHECK, mode, source location and change history.
- [ ] Apply statements in file/input order; report duplicates, missing targets and incomplete migration sets.
- [ ] Report every unsupported or ambiguous statement with file, line and statement index.
- [ ] Enforce file/count/size/statement limits and fail closed on malformed input.
- [ ] Build commands coverage without inferring vulnerability; UPDATE includes the SELECT/WITH CHECK caveat.

## Task 3: Tests and fixtures

- [ ] Valid table/policy fixtures, quoted names, multiple policies, multiple files, ordering.
- [ ] ALTER and DROP histories; missing/dropped policies; disabled RLS; not-found RLS.
- [ ] Comments, multiline input, strings containing semicolons, dollar-quoted function bodies.
- [ ] Unsupported statements, malformed quotes/parentheses, incomplete migration sets.
- [ ] File limits and location fields.
- [ ] Coverage suggestions and UPDATE caveat.

## Task 4: State and project lifecycle

- [ ] Add optional `importedInventory` to `Project` and `template: 'imported'`.
- [ ] `createImportedProject(inventory, name)` creates a project, a first empty suite and activates it.
- [ ] Convert inventory tables to `TableDefinition`s with unique display names for multiple schemas.
- [ ] `deleteImportedProject(id)` removes the project, its suites, scenarios and runs after UI confirmation.
- [ ] Existing state normalization must preserve imported metadata and tolerate older localStorage.

## Task 5: Import UI

- [ ] Multiple `.sql` selection, 20-file / 512 KB per file / 2 MB total limits.
- [ ] Readable per-file validation errors; reject non-`.sql`, empty, oversized and binary-looking input.
- [ ] Explicit notice: files stay in the browser, are not uploaded, stored or executed.
- [ ] Analyze locally, preview counts/RLS/policies/preview diagnostics, then create the imported project.
- [ ] Show recent imported projects with links; no raw source in state.

## Task 6: Policy inventory UI

- [ ] Static-analysis badge and “not a runtime test” callout.
- [ ] Tables with RLS `Enabled` / `Disabled` / `Not found in supplied files`; incomplete-table warning.
- [ ] Policy cards with command, roles, mode, USING, WITH CHECK, file:line and truncation marker.
- [ ] Statement history including ALTER/DROP and unsupported syntax.
- [ ] Four-command coverage hints; no “safe/vulnerable” labels.
- [ ] Suggested checks explicitly labelled, linked to the existing scenario builder with project, suite, table and operation.
- [ ] Delete imported project with confirmation and clear scope explanation.
- [ ] Imported schema note in reports; DEMO run labels remain unchanged.

## Task 7: Documentation and verification

- [ ] `docs/SQL_IMPORT.md`: supported grammar, parser decision, limits, privacy, limitations.
- [ ] In-app Docs section and privacy update.
- [ ] Run `npm test`, `npm run typecheck`, `npm run build`.
- [ ] Serve built app; upload valid and invalid fixtures; inspect import preview, created inventory, matrix/scenario availability and deletion.
- [ ] Report exact results, changed files, limitations and follow-up risks.

## Acceptance Criteria

- Supported migrations produce tables, explicit RLS states and policy expressions with locations.
- Unsupported/ambiguous statements appear as needs-review entries; nothing is silently inferred.
- Imported tables can be used by the existing scenario builder and matrix.
- Suggested checks are visually labelled suggestions and are never presented as observations.
- No database, network, shell, eval or SQL execution is involved.
- Raw SQL text is absent from persisted state.
- Existing tests, typecheck and build pass.
