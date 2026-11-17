# RLSpect Studio — Phase 2 Plan

- Status: proposal, awaiting owner approval
- Date: 2026-11-16
- Baseline: commit `a5f25ff`
- Related audit: `docs/BASELINE_AUDIT.md`
- No implementation has started; this plan does not authorise code changes.

## 1. Objective

Move the workbench from a polished demo to a trustworthy local evaluator that produces real customer value, without adding a live database connection, credentials, authentication, billing or SQL execution.

The recommended next milestone is:

> **Phase 2A — local schema and policy import:** let a user paste schema-only SQL (for example a Supabase SQL-editor export or `pg_dump --schema-only`) and convert `CREATE TABLE`, `ENABLE ROW LEVEL SECURITY` and `CREATE POLICY` statements into workbench tables and checks entirely in the browser.

This removes the most tedious part of adopting the tool (hand-recreating a schema) while preserving every Phase 1 safety boundary. It is preceded by a short hardening gate because two audit findings would otherwise undermine the value of any new feature.

## 2. Non-goals (explicit)

Still out of scope for Phase 2:

- Connecting to Supabase, PostgreSQL or any remote database
- Storing or accepting database credentials, JWTs, service keys or connection strings
- Executing SQL or user-uploaded code
- Live RLS verification
- Authentication, accounts, teams or multi-user sync
- Billing or any payment provider
- Network scanning
- Security certification, compliance claims or “safe” verdicts
- Database migrations or changes to any customer system

A live read-only mode is a possible later phase and requires a separate decision (section 6).

## 3. Prerequisite gate — Phase 1.1 trust hardening

Indicative effort: 1–2 days. Must land before Phase 2A.

### 3.1 Fix reproducibility (audit F-02)

- Replace the conflicting override with a spec that npm accepts, preferably `"rollup": "$@rollup/wasm-node"`.
- Verify from a clean checkout: `npm ci`, `npm test`, `npm run typecheck`, `npm run build`.
- Add CI (GitHub Actions) running those four commands on the supported Node versions.
- Add a short README with setup, scripts, demo/real boundaries and the Windows Rollup workaround.

Exit criteria: `npm ci` succeeds on a fresh machine; `npm ls --depth=0` no longer errors; CI is green.

### 3.2 Make the agreement metric honest (audit F-01)

Choose one definition and make code, copy and tests agree:

- Option A (recommended): agreement = `pass / (pass + fail)`; review is reported separately as unconfirmed; not-tested and privileged remain excluded.
- Option B: keep `pass / (pass + fail + review)` and change every label to say reviews count as unconfirmed.

Implement the decision in `summarizeResults`, update all five copy locations, and add a test that locks the denominator. Do not change the conservative classification rules.

Exit criteria: no surface claims exclusion that the code does not perform; a test fails if the definition drifts.

### 3.3 Add observation provenance types (audit F-03, F-04)

- Introduce an observation record: `source: 'simulated' | 'imported' | 'observed'`, `runId?`, `observedAt?`, `actor?`, plus the existing `actual` and `evidence`.
- Pass `IdentityKind` into `simulateObservation` and branch on privilege by kind, not by the literal `service-role` ID.
- Display the source per matrix detail and per report row. Keep the global DEMO banner.

Exit criteria: every displayed observation can answer “where did this come from?”; a second privileged test identity would be classified correctly.

### 3.4 Test baseline

- Add jsdom + React Testing Library.
- Cover: route smoke (`/`, `/app`, `/app/matrix`, `/app/reports`), scenario creation, run completion, report content and the agreement definition.
- Add ESLint and run it in CI.

Exit criteria: component and store behavior is tested, not only pure functions.

## 4. Phase 2A — Local schema and policy import

Indicative effort: 5–8 days after the gate.

### 4.1 User value

A Supabase developer can copy their schema SQL, paste it locally, review a parsed summary, and start writing expected-access checks against their real tables in under two minutes. No credentials, no connection, no upload.

### 4.2 Scope

1. **Input**
   - Paste area and local `.sql` file picker.
   - Size limit (for example 1 MB) and clear error for unsupported input.
   - Explicit notice: parsed locally, never executed, never transmitted.

2. **Parser (pure TypeScript, no dependencies if practical)**
   - Supported subset: `CREATE TABLE [IF NOT EXISTS] [schema.]name (...)`, column names/types, `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, `CREATE POLICY name ON table ...`, and basic `DROP`/comments handling.
   - Ignore unrelated statements safely; report what was skipped.
   - Handle quoted identifiers, schema prefixes, comments, dollar-quoted strings and multi-statement input.
   - Return structured results plus per-statement diagnostics with line numbers.

3. **Preview and validation**
   - Show parsed tables, columns, RLS enabled/disabled and policy counts.
   - Show unsupported or ambiguous statements as warnings, never guesses.
   - Require explicit confirmation before creating a project from the import.

4. **Project creation**
   - Create a project with `source: 'imported'`, a stored parse summary and a content hash, never the raw credential-like content.
   - Seed a first suite with no scenarios; do not invent expected access.
   - Policy presence is metadata only; it is not a security verdict.

5. **Provenance and reports**
   - Label imported schemas as “Imported from local SQL” with timestamp and file name.
   - Keep observations simulated until a future real mode exists.

### 4.3 Explicit safety rules

- No `eval`, `Function`, dynamic import of user content or SQL execution.
- No network call from the import flow.
- No database driver or Supabase SDK added in this phase.
- Display all parsed identifiers as text (React escaping); never inject SQL into HTML.
- Large or malformed input fails closed with a diagnostic; it never blocks the app.
- The feature must not imply that imported policies were tested or are correct.

### 4.4 Acceptance criteria

- A representative Supabase schema export parses into the expected tables, RLS flags and policy counts.
- Malformed SQL produces actionable diagnostics and no partial project unless the user explicitly accepts the valid subset.
- Imported projects work in Overview, Matrix, Scenario builder, Runs and Reports with existing DEMO labels.
- Re-importing the same schema is idempotent or clearly presented as a new version, without duplicate silent merges.
- Unit tests cover parser happy paths and edge cases; an RTL test covers the end-to-end import flow.
- `npm ci`, test, typecheck, lint and build are green in CI.

### 4.5 Suggested data changes

- `TableDefinition`: add `source`, `importedAt`, optional column constraints.
- New `PolicyDefinition`: name, table, command, roles, `using`/`with check` text (stored as inert text), source.
- `Project`: add `schemaSource: 'manual' | 'imported'`, `importSummary`.
- Storage: bump the persistence payload version and migrate existing demo state.
- Keep raw SQL out of localStorage except an optional short preview; a hash and summary are enough.

## 5. Phase 2B — Manual evidence capture and stronger review workflow

Indicative effort: 3–5 days. Can follow 2A.

- Let an operator attach a manually run query observation (for example row count and a pasted result snippet) to a scenario.
- Mark such evidence as `source: 'observed'` but `operator-provided`, distinct from tool-verified execution.
- Enforce that unknown or missing evidence stays in review.
- Keep completed runs as immutable snapshots; move review flags to per-run annotations or a separate queue.
- Add a “provenance” column to every report row and an explicit limitation for operator-provided evidence.

## 6. Phase 2C — Deferred: live read-only execution

Not approved and not part of Phase 2. A live mode would require, at minimum:

- A separate owner decision and security review
- A server-side component or carefully designed client flow for secret handling
- Explicit least-privilege database roles, never the service role
- Test identities with real JWTs, isolated fixture data and cleanup
- Rate limits, audit logs, timeout and cost controls
- Clear separation between simulated and live observations in storage, UI and reports
- Legal/privacy review for customer data

Until that decision, the product must continue to state that no database is contacted.

## 7. Delivery sequence

| Milestone | Content | Depends on | Exit gate |
| --- | --- | --- | --- |
| 1.1 | Reproducible install, CI, metric definition, provenance types, RTL/lint baseline | Owner approval | Clean `npm ci`; all gates green; copy matches code |
| 2A | Local schema/policy import with preview and diagnostics | 1.1 | Parser and import tests pass; safety rules verified |
| 2B | Manual evidence capture, immutable runs, provenance in reports | 2A | Evidence source visible per result; no regression in demo honesty |
| 2C | Live read-only execution | Separate decision | Security review and explicit authorisation |

## 8. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| New feature amplifies the existing metric ambiguity | Fix agreement and provenance before importing schemas |
| Parser over-promises (partial SQL treated as complete) | Report skipped statements; require confirmation; fail closed |
| Users read imported policy metadata as a security result | State that policies are metadata, never tested; keep DEMO labels and no verdicts |
| Credential leakage | No credential fields in Phase 2; never store raw SQL dumps by default |
| Windows Rollup native binary block | Keep the WASM alias and document it; verify on CI Linux and Windows |
| Demo confidence erodes if simulated duration/provenance confuse users | Fix labelling (audit F-05) and show observation source |
| Scope creep toward live execution | Enforce non-goals in section 2; live mode requires a new decision |

## 9. Success metrics

- Time from paste to a usable imported project: under 2 minutes in usability testing.
- 100% of displayed observations carry an explicit source.
- Zero unlabelled simulated results in UI and reports.
- Fresh clone to green CI: documented and repeatable.
- Agreement definition has one source of truth enforced by tests.
- At least one RTL end-to-end test per critical flow.

## 10. Decision requested

Owner approval is requested for:

1. The agreement definition: Option A (exclude review from the denominator) or Option B (keep it and change the copy).
2. Phase 1.1 hardening as the immediate next work item.
3. Phase 2A local schema/policy import as the next customer-facing milestone.
4. Confirmation that live database execution remains out of scope until a separate security decision.

## 11. Phase 4 status (2026-11-17)

The decisions this plan depended on have been implemented on `fix/release-readiness`:

- Agreement is now `pass ÷ (pass + mismatch)` over decided checks (Option A). Review,
  not-tested and privileged checks are excluded from the denominator; zero is shown as `—`.
- Every observation carries explicit provenance, and provenance is visible per result and per
  report row.
- The prefixed agreement and provenance risks in section 8 are mitigated by tests and CI.
- Live database execution remains out of scope; no connection, credential or execution path
  was added.

See `docs/BASELINE_AUDIT.md` section 13 for the verification record and remaining issues.
