# RLSpect Studio — Phase 0 product requirements

- Status: product definition; proposed, not implementation authorization
- Scope: Phase 0 documentation only
- Evidence baseline inspected: repository README, routes, types, store, SQL-import, pgTAP-export and verified-evidence documentation as present on 2026-11-30

This document defines the product boundary and testable requirements for a trustworthy,
local-first RLS regression workbench. It does not claim that proposed behavior exists, and it
does not authorize code, deployment, database access, or execution changes. The 22 numbered
entries are product modules for planning and acceptance; they are not a claim that the source
tree contains 22 separately packaged code modules.

## 1. Product outcome

Help a Supabase/PostgreSQL developer express expected row-level access, inspect a conservative
static inventory, and distinguish expectations from observations and imported execution
artifacts. The product should make uncertainty and provenance visible rather than turn limited
evidence into a security verdict.

The primary user's outcome is a reviewable, reproducible record of:

1. what workspace, project, schema snapshot, suite, and scenarios were selected;
2. what access was expected and why;
3. whether an observation is simulated, unrun, or derived from a specific imported artifact;
4. which assertions and environmental declarations support a parsed result; and
5. what was not tested, not parsed, or cannot be concluded.

### Phase 0 is

- Requirements and user-journey definition grounded in repository behavior and documented
  limits.
- Explicit separation of blank user workspaces, optional fictional sample data, and evidence
  provenance.
- A provisional browser-local-first architecture with an optional local companion CLI.
- Measurable acceptance criteria and failure/security expectations for all 22 product modules.

### Phase 0 is not

- A feature implementation, migration, redesign, release, or production-readiness claim.
- A live scanner, remote database client, hosted service, authentication/accounts system,
  team-sync service, or credential manager.
- A promise that static policy parsing proves policy correctness.
- A promise that test-pack generation, local execution, or a parsed pass proves a database is
  secure.
- An AI/LLM recommendation service. Current repository documentation says no AI provider is
  wired in; deterministic rules and static parsing are the evidenced models.

## 2. Evidence and product boundaries

### 2.1 Repository facts used as constraints

The current app is a React/Vite browser application. Its documented behavior includes local
expected-access authoring, static SQL text parsing, a seeded fictional demo, deterministic
simulation, strict classification, local reports, unexecuted pgTAP export, and local parsing of
imported TAP/pg_prove/RLSpect JSON. The app itself does not connect to a database, authenticate,
execute SQL, or upload artifacts. Imported execution evidence is self-declared and cannot
authenticate who ran it or where it ran. Static import has a documented finite PostgreSQL
subset and produces warnings for unsupported statements. The current initial state is seeded
with sample projects, suites, scenarios and runs; it is not a blank workspace.

These are constraints/evidence, not a claim that every route or acceptance requirement below
is production-ready. Preserve the existing honesty rules: unknown or partial evidence cannot
be a pass; privileged/service-role context is excluded from user-access scoring; agreement is
`pass / (pass + mismatch)` over decided checks, with a zero denominator shown as unavailable;
and demo observations stay explicitly simulated.

### 2.2 Non-negotiable product invariants

1. **No remote access.** Neither browser nor optional CLI may connect to hosted Supabase,
   PostgreSQL, or another remote target. No telemetry, upload, hosted parser, external AI,
   account sync, or remote execution is in scope. A user's local static-app delivery is
   separate from product runtime data flows; deployment hosting does not grant the product
   permission to contact user systems.
2. **Browser is local-first.** Inputs are processed in the browser. Persistence, if enabled,
   is explicitly local and user-controlled. Do not silently export data or call a service.
3. **Execution is an exceptional, explicit opt-in.** The browser never executes imported or
   generated SQL. If the optional companion CLI is built later, it may execute only a
   selected, generated test pack, after a distinct informed confirmation, against an
   explicitly disposable isolated local environment. It must reject remote/hosted targets;
   no fallback to another environment is permitted. No general SQL shell or automatic
   migration runner is implied. Generated SQL can invoke database functions and triggers;
   isolation, target review and explicit consent are essential, not a guarantee of harmless SQL.
4. **Blank means blank.** A new user workspace starts with no sample projects, test outcomes,
   evidence, or inferred findings. It may show an instructional empty state and offer an
   explicit “Open sample workspace” action.
5. **Sample is separate.** Fictional sample content lives in a clearly marked, isolated sample
   workspace. Opening it must not copy, merge, or relabel its project, scenarios, runs or
   evidence as the user's own. Reset/sample actions never destroy user work silently.
6. **Evidence source is first-class.** At minimum distinguish authored expectation, static
   imported metadata, demo fixture/simulation, unrun/generated pack, and imported execution
   artifact. A source must never be inferred from result values or silently upgraded.
7. **No security verdict.** “Parsed assertions passed” is the maximum claim for imported
   execution evidence. A pass is limited to the matching pack/assertions, does not certify the
   database, and does not prove environment honesty, identity, complete schema coverage, or
   policy correctness.
8. **Fail closed.** Missing, malformed, contradictory, ambiguous, stale, unsupported, or
   out-of-scope information becomes a visible error/warning/review state, never a successful
   inference.
9. **Human-readable and reversible.** Before destructive local actions, explain effect, scope
   and recovery limits; require confirmation. Provide export/backup paths where feasible.
10. **No unsupported AI claims.** Any later suggestion feature must identify its deterministic
    inputs/rules and uncertainty. It may not imply that it has run a model or tested a system
    unless that is actually true and separately disclosed.

### 2.3 Provisional architecture

The **provisional** architecture is a static/browser-local application plus an **optional local
companion CLI** for a future, narrowly scoped execution flow. It is not a decision to implement
the CLI. The browser remains the authoring, static parsing, review, local persistence, evidence
import and report surface. It generates an unexecuted pack and can hand off/download it; it does
not spawn a shell or invoke a database driver. The optional CLI, if separately approved and
implemented, is the only proposed execution boundary.

The CLI must require the user to select a generated pack and explicitly approve execution and
the destructive/disposable nature of the target. It must use an isolated disposable local
environment only, verify the expected local stack/target before acting, refuse ambiguous or
remote endpoints, and fail closed when target identity/isolation cannot be established. Any
reset/drop/recreate behavior needs a separate explicit confirmation naming the exact local
project/environment and the data that will be destroyed. The CLI must not read or forward
credentials to a remote endpoint. It may use only the local mechanisms needed to address the
approved disposable stack; access scope and data flow require a separate implementation and
security review.

This boundary is deliberately stricter than the repository's current documented workflow,
where a user may run a downloaded pack in their own local setup. The product must not add
remote execution or describe the present browser app as executing tests. This document does
not authorize a companion implementation.

## 3. Core domain and provenance model

These are product concepts, not a schema migration proposal.

| Record | Purpose and required distinction |
| --- | --- |
| Workspace | A user workspace or the isolated fictional sample workspace. Identity is local; no account or sync is implied. |
| Project | User-defined project and schema context. Source is explicit: user-authored, statically imported, or sample fixture. |
| Schema snapshot | Static imported metadata plus source file names, import time, parser version/rules, warnings, and content fingerprint where supported. Raw input is not retained by default. Snapshot scope is not silently treated as a complete database schema. |
| Suite | A named collection of expected-access scenarios associated with exactly one project. |
| Scenario | An authored expectation: table, operation, identity kind, allow/deny, rationale, and evidence requirement. Expectations are not observations. |
| Run | A run record with execution mode, timestamp and scope. Demo simulation and optional local CLI execution must be different modes/types and never be blended. |
| Observation | Result plus source, timestamp, applicable run/artifact, and limits. Demo values remain simulated; unrun is not deny; missing is not pass. |
| Test pack | Generated SQL/readme with explicit unexecuted state, exact project/suite/scenario identity and reproducible hash. |
| Execution artifact | Imported bytes and recomputed digest; parsed assertions, match states, environment declarations, warnings/errors and pack identity. Self-declared target is not authenticated target. |
| Report | A derived view of a selected run or one selected execution artifact. Demo and artifact-derived reports are separate products, clearly titled and never combined into a single pass rate. |

### Blank, sample and evidence lifecycle

- **Blank user workspace**: zero projects, suites, scenarios, runs, observations and imported
  evidence. The UI can offer a walkthrough, but tutorial values are not stored as user
  observations.
- **Sample workspace**: fixed fictional data labelled `sample` at workspace and row level.
  Its output is always marked as fixture/simulated. It has a clearly visible exit back to the
  user workspace; there is no bulk copy/merge by default.
- **Imported schema**: static metadata only; records file list, parse status and warnings.
  Import does not make an observation and does not imply execution.
- **Generated pack**: `unexecuted` until a distinct permitted execution occurs; export alone is
  not execution.
- **Imported execution evidence**: a parser's interpretation of user-selected bytes. Store
  recomputed artifact hash, source filename, format, pack association, parser results,
  self-declared environment and integrity issues. Never represent it as authenticated or
  independently verified.
- **Optional local CLI result**: if later approved, record which exact pack and local disposable
  target were confirmed, execution time, raw output/artifact and failure/cleanup status. Do not
  upgrade evidence if execution was interrupted or cleanup/target checks failed. No remote
  target is supported.

## 4. Module requirements (22)

Each entry specifies user problem/journey, inputs, outputs, logic/model, failures,
security/privacy boundary, and measurable acceptance/tests. Criteria are proposed gates for
future work; they are not claims of current test coverage.

### M01 — Product entry and workspace boundary

- **Problem / journey:** A new developer needs to know what the app does and whether they are
  in an empty personal workspace or fictional sample. They enter, choose a workspace, and can
  return to the other without confusion.
- **Inputs → outputs:** User selection and first-run state → blank user workspace or explicitly
  opened sample workspace, with mode shown on every relevant page.
- **Logic/model:** Blank is the default for new work. Sample is opt-in and separately scoped;
  mode changes switch context rather than copy records.
- **Failures:** Missing/corrupt local state offers recovery/reset without falling back to
  sample data. If a mode cannot be identified, show a blocking warning, not unlabeled records.
- **Security:** No account, remote workspace discovery, telemetry or cross-workspace leakage.
- **Acceptance/tests:** Fresh profile has 0 projects/runs/evidence; sample appears only after
  explicit choice; switching back preserves blank/user data; automated route/state test asserts
  no sample IDs or sample results appear in the user workspace.

### M02 — Overview and attention summary

- **Problem / journey:** A developer wants a truthful short view of what is authored, unknown,
  mismatched, or in need of review, and follows a finding to its source.
- **Inputs → outputs:** Active workspace/project, suites, scenarios, runs and provenance →
  counts, selected project context, recent activity and navigable attention items.
- **Logic/model:** Derive summaries from records; no extra inference. Agreement uses only
  decided pass/mismatch records; review, untested and privileged records are excluded; zero
  denominator is unavailable. Sample labels remain visible.
- **Failures:** Empty project, no completed run, corrupt counts, missing project or stale links
  get explicit empty/recovery states; never show a fabricated zero-percent result.
- **Security:** Never leak another workspace's records in summary aggregates. No security score
  or global “secure” state.
- **Acceptance/tests:** For a fixed fixture, displayed totals equal recomputed inputs; no-check
  state shows no agreement percentage; each attention row links to the correct record; both
  sample and user mode expose provenance.

### M03 — Project management

- **Problem / journey:** User organizes work around an application/schema and creates or selects
  a project before authoring scenarios.
- **Inputs → outputs:** Project name, optional description/schema and explicit source/type →
  project record, project list, selected project.
- **Logic/model:** Validate required fields and uniqueness policy; do not generate observations.
  Blank project creation should start with no scenarios/runs. Any starter schema/template must
  be an explicit sample action.
- **Failures:** Invalid/duplicate names and storage failures are reported without partial,
  hidden project creation.
- **Security:** Local text only; sanitize for display; no connection URL/key input.
- **Acceptance/tests:** Create/select/rename/delete behavior matches confirmation and retention
  rules; a newly created blank project contains no fixture evidence; invalid form leaves
  state unchanged.

### M04 — Project detail and schema context

- **Problem / journey:** User needs to inspect a project's schema context, suites, checks,
  snapshots and lifecycle before choosing next work.
- **Inputs → outputs:** Project ID and associated local records → detail summary, explicit
  schema/import state, links to suites/inventory/matrix.
- **Logic/model:** Derive counts from the selected project only. Distinguish no schema data,
  imported subset, and known unsupported statements; do not infer missing means disabled.
- **Failures:** Deleted/missing project, empty schema, or mismatched suite association yields
  not-found/incomplete state with safe navigation.
- **Security:** Strict project scoping; imported SQL text and identifiers render as inert text.
- **Acceptance/tests:** Create multiple projects with deliberately distinct tables and assert
  no counts or links cross; unknown schema state is never rendered as confirmed disabled.

### M05 — Static SQL migration import

- **Problem / journey:** A developer wants to convert locally selected migration text into a
  reviewable inventory without a live connection or manual re-entry.
- **Inputs → outputs:** User-selected `.sql` files → local parse result, source locations,
  statement summaries, diagnostics, optional confirmed static-import project.
- **Logic/model:** Whitelist-only tokenizer/parser, documented supported subset and limits;
  source ordering is explicit. Unsupported or ambiguous statements are warnings/review, not
  guessed. Static import is distinct from runtime observation.
- **Failures:** Empty/binary/oversized/malformed input and unsupported statements produce
  actionable diagnostics; a rejected batch creates no partial project. User confirms project
  creation after preview.
- **Security:** Process in browser; no `eval`, execution, shell, upload, database connection, or
  persistence of raw files by default. Bound file count/bytes/statements/expression length.
- **Acceptance/tests:** Fixture corpus verifies correct tables/policies/RLS state and line
  locations; malformed/unsupported/limit cases fail closed; network-spy test confirms no
  product request; no project exists before confirmation; imported data is not labeled tested.

### M06 — Policy inventory

- **Problem / journey:** User needs a compact, source-linked description of what supplied
  migrations statically declare, including incompleteness.
- **Inputs → outputs:** Imported inventory and selected project → table/RLS/policy list,
  statement history, coverage hints, warnings and source locations.
- **Logic/model:** Display parsed metadata; preserve `enabled`, `disabled`, and `not found` as
  different states; operation coverage hints are suggestions only and do not parse policy
  expressions into verdicts.
- **Failures:** No import, incomplete import, policy references to undefined tables, unsupported
  DDL, or stale/outdated inventory remain visible as limits.
- **Security:** Render policy expressions and identifiers as text; no policy body is run or
  sent elsewhere.
- **Acceptance/tests:** Known parser fixture shows each RLS state distinctly; unsupported SQL
  stays in warning count; no wording asserts “safe/vulnerable”; every displayed policy links to
  a file/line where available.

### M07 — Test suite management

- **Problem / journey:** User groups related expectations into a meaningful review/execution
  boundary.
- **Inputs → outputs:** Selected project, suite name/description → suite scoped to exactly one
  project and visible suite list.
- **Logic/model:** A suite organizes expectations; it is not a run or proof. Empty suites are
  valid and remain empty.
- **Failures:** Missing project, invalid name, or orphan/mismatched suite shows a recoverable
  error; do not silently reassign scenarios.
- **Security:** Local data only; no sharing/permissions claims.
- **Acceptance/tests:** Suite cannot contain a scenario from a different project; empty suite
  generates no test assertions; deletion warning states any records affected.

### M08 — Suite detail and coverage

- **Problem / journey:** User inspects the suite's intended coverage and chooses which
  expectations to add or run.
- **Inputs → outputs:** Suite and scenarios → operation/identity coverage, rationale, source
  links, missing/untested areas.
- **Logic/model:** Coverage is a count/visualization of authored scenarios only; static policy
  hints do not count as tested coverage.
- **Failures:** Stale suite, no scenarios, duplicate/missing table references, or unavailable
  schema fields are surfaced as incomplete.
- **Security:** Do not imply percentage is database-wide coverage; isolate workspace and project.
- **Acceptance/tests:** Coverage counts match authored scenario fixtures, including an empty
  suite; sample scenarios are identified as sample; every coverage display describes its
  denominator.

### M09 — Expected-access scenario authoring

- **Problem / journey:** User records what a named identity should be allowed or denied for a
  table operation before observing anything.
- **Inputs → outputs:** Project/suite, table, `SELECT|INSERT|UPDATE|DELETE`, identity kind,
  expected allow/deny, rationale and required-evidence notes → authored scenario with
  observation state explicitly unrun/unknown.
- **Logic/model:** Validate referential scope; expectations remain independent of observations.
  Privileged identity is context, never a user-pass assertion.
- **Failures:** Missing table/identity/suite, invalid operation or conflicting duplicate
  scenario prompts correction; no silently defaulted allow.
- **Security:** No user credentials/JWTs; do not collect real personal data for identity names;
  text is inert and local.
- **Acceptance/tests:** Creating an expectation changes no observation or run; all four
  operations and both expected outcomes serialize/restore; privileged kind is excluded by
  classifier; invalid associations are rejected.

### M10 — Access matrix

- **Problem / journey:** User compares expectations and available observations by table,
  operation, and identity, then drills into exact supporting evidence.
- **Inputs → outputs:** Selected project/suite scenarios and sourced observations → filterable
  cells with expected, observed, classification, source and detail.
- **Logic/model:** Same strict shared classifier as overview/report. Unknown, missing/partial
  evidence never becomes pass; privileged is separated; matrix does not infer a live result.
- **Failures:** Empty matrix, stale records, unknown identities or unmatched artifacts display
  review/empty states without false green cells.
- **Security:** No cross-project aggregation, hidden data disclosure, or claim that a cell
  certifies policy behavior.
- **Acceptance/tests:** Table-driven classifier fixtures cover allow/deny agreement, mismatch,
  unknown, unrun, partial evidence and privileged; filter results retain correct IDs/provenance.

### M11 — Deterministic insights and suggestions

- **Problem / journey:** User wants next-step prompts for incomplete, unmatched or failed
  records without relying on opaque model output.
- **Inputs → outputs:** Authored records, parsed assertions, parser warnings and deterministic
  metadata → rule-labelled findings with reason, scope and suggested review action.
- **Logic/model:** Fixed deterministic rules, not an AI provider; every finding cites the data
  and rule that produced it and is advisory. Never infer vulnerability from absent policy.
- **Failures:** Inconsistent or missing inputs produce “cannot determine” or no suggestion,
  not a confident conclusion; stale rules/inventory show version/context.
- **Security:** No remote inference, source-code upload, model prompt, or arbitrary query
  generation.
- **Acceptance/tests:** Deterministic same-input/same-output tests; unknown IDs, missing
  assertions and incomplete environment generate advisory findings; tests assert no finding
  uses a secure/vulnerable verdict.

### M12 — Demo simulation

- **Problem / journey:** New users need a safe way to learn the workflow without mistaking
  fictional behavior for a real test.
- **Inputs → outputs:** Explicit sample workspace and selected sample suite → reproducible
  demo run with each result labelled `demo-simulation` or `demo-fixture`.
- **Logic/model:** Deterministic simulator on fictional fixtures only. Demo execution mode
  cannot mutate the target database and cannot be selected as local execution evidence.
- **Failures:** Empty suite reports no simulation; interrupted run is incomplete, not passed;
  fixture drift is labelled as such.
- **Security:** No remote target, SQL execution, credential input, or impersonation of actual
  users.
- **Acceptance/tests:** Repeated equivalent demo inputs yield the same outcomes; no network or
  SQL call occurs; user workspace cannot start a simulation that is presented as an
  observation of its own database; demo provenance appears in all rows and exports.

### M13 — Run history

- **Problem / journey:** User needs to find a prior demo run or, if separately implemented, a
  permitted local CLI run and understand which type it was.
- **Inputs → outputs:** Local run records → chronological, filterable history with project,
  suite, status, scope and execution mode.
- **Logic/model:** Snapshot history is immutable; demo and CLI runs remain separate; no
  aggregation mixes them.
- **Failures:** In-progress/interrupted/invalid records remain visibly incomplete; missing
  referenced project/suite shows an orphan warning.
- **Security:** Local scope; no run data uploaded or remotely discoverable.
- **Acceptance/tests:** Mixed-mode fixture proves distinct labels/filters and separate totals;
  deleting/renaming a project follows explicit retention policy; incomplete run is not counted
  as completed/pass.

### M14 — Run detail and result ledger

- **Problem / journey:** User traces a particular outcome to its expected rule, observation,
  provenance and limitations.
- **Inputs → outputs:** Run ID and immutable result snapshot → per-row details, filters,
  classifier rationale, source/artifact association and warnings.
- **Logic/model:** Recompute/validate presentation from immutable run snapshot; preserve the
  original scenario expectation and observation source at run time.
- **Failures:** Missing run, interrupted run, malformed snapshot or unavailable evidence yields
  not-found/incomplete state, never a reconstructed pass.
- **Security:** Escape imported descriptions and arbitrary labels; do not expose secrets because
  none are accepted.
- **Acceptance/tests:** Snapshot remains stable when scenario is later edited; every result
  includes mode/source; a malformed stored run is rejected or downgraded by validation.

### M15 — pgTAP pack generation

- **Problem / journey:** User wants a reproducible SQL test pack derived from eligible authored
  scenarios to run outside the browser.
- **Inputs → outputs:** Selected imported inventory, project, suite and scenarios → preview,
  excluded-scenario reasons, unexecuted SQL/readme, scenario IDs and SHA-256 identity.
- **Logic/model:** Conservative eligibility checks use only known parsed facts; unsupported
  cases are excluded with stable reason codes. Output is deterministic for the same inputs.
- **Failures:** Missing/outdated inventory, unsupported key/ownership/foreign-key/policy case,
  no eligible scenarios or generator inconsistency blocks generation or yields explicit
  exclusions; never silently omit.
- **Security:** Browser generates inert downloadable text only; no execution, credentials,
  remote target, or raw source leakage. Pack prominently says `UNEXECUTED`.
- **Acceptance/tests:** Golden fixtures verify deterministic bytes/hash, eligibility and
  exclusion reasons; generated pack contains no secret/connection string; creating a pack
  cannot create an execution record.

### M16 — Optional local companion CLI (proposed)

- **Problem / journey:** A user who deliberately wants runtime assertions needs a transparent
  way to execute the generated pack only in a disposable local environment and bring output
  back for parsing.
- **Inputs → outputs:** User-selected pack, exact local target identity, explicit execution
  consent, and separate destructive-reset consent when needed → bounded execution output,
  exit status and cleanup status, all locally available for import.
- **Logic/model:** Optional, independently approved companion; no auto-run on pack download.
  Validate pack identity/hash and local disposable target before start; run only generated pack;
  reject remote/ambiguous targets. Abort safely on failed preflight. This module has no
  implementation commitment in Phase 0.
- **Failures:** Missing consent, hosted/remote endpoint, target ambiguity, isolation failure,
  timeout, failed preflight, interrupted run or cleanup failure prevents a pass; destructive
  action never retries against another target.
- **Security:** No remote access, unrestricted SQL shell, automatic migration application,
  production credentials or network fallback. Pack execution may invoke database-side user
  code and cause side effects even with transactions; isolation and review are mandatory.
  Target identification, process
  permissions, cancellation, output handling and reset gates require independent security
  review before implementation.
- **Acceptance/tests:** With a test harness, valid disposable local target succeeds only after
  consent; hosted/ambiguous target and absent consent are refused before database action; reset
  requires exact second confirmation; interrupted or cleanup-failed run is non-passing; network
  egress test confirms no remote connection attempt.

### M17 — Execution-evidence import and parser

- **Problem / journey:** User brings back TAP, pg_prove or supported RLSpect JSON output and
  wants a cautious, inspectable interpretation.
- **Inputs → outputs:** Explicit local file selection, format and selected project/suite/pack →
  parsed assertions, plan, totals, hashes, target declaration, match results, integrity issues.
- **Logic/model:** Fixed parser and strict scenario-ID matching; recompute hash from bytes;
  reparse JSON raw TAP; require complete ordered plan and exact pack identity for a parsed
  pass. Keep self-declared target distinct from authenticated fact.
- **Failures:** Invalid, oversized, malformed, contradictory, hosted-hint, summary-only,
  missing-plan, skipped, unmatched or stale-pack input is invalid/incomplete or failed, never
  green by omission.
- **Security:** Parse as text/data; never execute, upload or open artifact links. Bound bytes and
  assertion counts; escape content. Raw evidence retention is disclosed and controllable.
- **Acceptance/tests:** Parser fixtures cover all supported formats and integrity edge cases;
  tampered hash, conflicting target, missing scenario and incomplete plan cannot pass; browser
  network test shows no upload; file remains unchanged.

### M18 — Evidence ledger, provenance and revalidation

- **Problem / journey:** User needs to inspect, compare, remove and re-verify imported evidence
  without confusing it with sample or simulated records.
- **Inputs → outputs:** Stored evidence, recomputed pack, raw artifact when available, current
  authored scenario inventory → evidence ledger/detail with status, provenance, match table and
  revalidation result.
- **Logic/model:** Derive status/totals from raw TAP and recorded pack identity; local storage
  is untrusted and may be edited. Store recomputed artifact digest and exact provenance;
  downgrade if evidence no longer validates.
- **Failures:** Missing raw bytes, legacy/partial JSON, changed scenario inventory, deleted
  pack, tampered local state or unverifiable source becomes incomplete/invalid, with reason.
- **Security:** No cryptographic authenticity claim; no server copy. Separate sample evidence
  from user workspace. Deletion clearly describes whether raw content is also removed.
- **Acceptance/tests:** Load-time tests mutate status/totals/IDs/hashes and confirm recomputed
  downgrade; remove action deletes the selected record only; status is never trusted from
  storage; source is visible on each ledger row.

### M19 — Demo reports

- **Problem / journey:** User wants a shareable/printable summary of a selected demo run for
  discussion or teaching.
- **Inputs → outputs:** One completed demo run, author label and review-queue choice → local
  preview/print/HTML/clipboard summary prominently marked DEMO.
- **Logic/model:** Build only from one immutable demo-run snapshot; do not combine imported
  evidence or claim database execution.
- **Failures:** No completed run, clipboard/print/download unavailable, or incomplete run gets
  a clear message; no blank successful export.
- **Security:** Export remains user initiated; HTML escapes content; no upload, remote render,
  signing or hidden data.
- **Acceptance/tests:** Report fixtures contain provenance and explicit non-certification limits;
  script-injection strings render inert; exports include only selected run; clipboard denial
  reports that nothing was copied.

### M20 — Parsed execution reports

- **Problem / journey:** User needs a separate report for one imported execution artifact that
  accurately communicates what parsed assertions support and what remains unproven.
- **Inputs → outputs:** Exactly one selected, revalidated execution-evidence record →
  local report/JSON export with artifact and pack identity, parsed status, warnings, scope and
  self-declared environment.
- **Logic/model:** Derive from the artifact, never merge sample/demo reports or aggregate
  unrelated runs into a certification. Wording is “Parsed assertions passed” at most; clearly
  state environment is not independently authenticated.
- **Failures:** Invalid/stale/incomplete evidence cannot emit a passed summary; report remains
  available only as an explicitly incomplete diagnostic if appropriate.
- **Security:** HTML and JSON escape/serialize safely; exports are local and unsigned; no
  signature/authenticity/security guarantee is implied.
- **Acceptance/tests:** Passed fixture report is scoped to its exact suite/pack/artifact; partial
  and hosted/unstated artifacts cannot show pass; XSS fixture is inert; report does not include
  a global secure/certified label.

### M21 — Docs, help and limits

- **Problem / journey:** User needs to understand setup, supported inputs, labels, workflow and
  limits before acting on results.
- **Inputs → outputs:** User's selected help topic → plain-language guide, source-linked
  definitions, troubleshooting and safety boundaries.
- **Logic/model:** Documentation is versioned with the product and must match actual behavior;
  distinguish current capability from proposal/roadmap.
- **Failures:** Unknown topic or outdated links leads to a useful index, not unsupported claims.
- **Security:** No live help service or collection of user data; examples use fictional values
  and contain no credentials.
- **Acceptance/tests:** Documentation checks/links and manual review confirm every claim has an
  implementation or is marked proposed; user test verifies difference between simulation,
  static import, unexecuted pack and imported evidence.

### M22 — Settings, local persistence, export and reset

- **Problem / journey:** User controls local retention, display preferences and deletion of
  local records, and can recover or leave the product.
- **Inputs → outputs:** Persistence/theme/motion/density preferences, export/backup request,
  reset/delete confirmation → updated local settings, downloadable user-selected backup, or
  scoped deletion result.
- **Logic/model:** Persistence is opt-in and disclosed; disabling it removes the app's local
  persisted workspace data. Sample reset is scoped to sample; user-workspace deletion is
  separate and explicit. Recovery rejects invalid/future state rather than treating it as
  verified.
- **Failures:** Storage unavailable/full, malformed backup, blocked download, or interrupted
  deletion shows an actionable result and does not claim success prematurely.
- **Security:** No hidden sync, browser fingerprinting, credential setting, telemetry, or
  remote backup. Explain local storage is editable and not tamper-proof; evidence is
  revalidated.
- **Acceptance/tests:** Storage-disabled and reload tests confirm no persistence; reset requires
  confirmation and affects only named scope; corrupt/future state is safely rejected; backup
  round-trip retains provenance; privacy/network tests observe zero product data egress.

### Additional domain requirements

The route-oriented M01–M22 above are complemented by these domain modules;
the numbered entries are not a claim that every requested domain is already
implemented. These capabilities are scoped and staged in the roadmap.

#### D01 — Tables, relationships, roles and grants

- **Problem/journey:** A developer needs to know which structures and privileges
  are known before designing expectations. Inspect inventory and follow links
  from a table to columns, relationships, roles and grants.
- **Inputs → outputs:** Ordered source files and optionally separately sourced
  local catalog facts → source-attributed table/column/key/relationship and
  role/grant records with unresolved references and unknown states.
- **Logic/model:** Stable schema-qualified identities, source revision,
  declaration/event order, grantor/grantee/privilege and uncertainty; do not
  equate a missing declaration with absent runtime access.
- **Failures/security:** Missing migrations, dynamic DDL, inheritance, external
  roles or permissions that cannot be resolved are visible; source parsing does
  not execute SQL or infer effective authorization.
- **Acceptance/tests:** Import fixtures with cross-schema foreign keys,
  composite keys, role membership, grants/revokes and unsupported alterations;
  assert relationships and provenance are correct and unsupported semantics
  cannot become an asserted effective grant.

#### D02 — Policy expressions and security findings

- **Problem/journey:** Reviewers need understandable reasons for suspicious
  policies, rather than a binary security score.
- **Inputs → outputs:** Policy expression, operation, role, source and supported
  schema facts → rule-specific findings, source spans, confidence, rationale,
  unknowns and links to tests/manual review.
- **Logic/model:** Versioned deterministic rules distinguish permissive and
  restrictive policy behavior where supported; model USING/WITH CHECK, grants,
  ownership and bypass as separate conditions, never assume full evaluation.
- **Failures/security:** Unsupported SQL, dynamic functions, views, triggers,
  partitions, SECURITY DEFINER and search_path remain unknown unless modeled.
  Static findings are potential concerns, not confirmed vulnerabilities.
- **Acceptance/tests:** Positive, negative and ambiguous SQL fixtures identify
  exact rule/source; unsupported constructs never silently become safe; compare
  selected scenarios against disposable PostgreSQL behavior.

#### D03 — Policy comparison and regression

- **Problem/journey:** A team needs to see meaningful policy/schema changes and
  whether prior expected-access tests are stale.
- **Inputs → outputs:** Two explicit source revisions, scenarios and evidence →
  change list, affected tests and untested/unknown deltas.
- **Logic/model:** Revisioned snapshots and deterministic identity matching;
  preserve both sides, distinguish rename uncertainty and stale execution.
- **Failures/security:** Missing versions, ambiguous identities and changed
  target invalidate comparison conclusions, not produce a clean result. Imports
  stay local; no automatic SQL application.
- **Acceptance/tests:** Compare added/removed/changed policies, role grants and
  tables, including rename ambiguity and changed pack identity; show stale and
  unsupported cases rather than a false no-regression verdict.

#### D04 — Remediation recommendations

- **Problem/journey:** A reviewer needs a safe, technically justified next step
  after a finding or failed test.
- **Inputs → outputs:** Finding, evidence, PostgreSQL version and schema context
  → proposed human-readable action, assumptions, source and validation steps.
- **Logic/model:** Versioned deterministic templates link to exact findings;
  changes remain proposals and cannot be auto-executed.
- **Failures/security:** Insufficient context yields manual review, not SQL
  fabricated as an assured fix; preserve raw evidence and reviewer decisions.
- **Acceptance/tests:** Unsupported or conflicting contexts withhold a concrete
  fix; supported advice cites evidence and includes a regression test.

#### D05 — Project history

- **Problem/journey:** Users need to understand what changed and which result
  applies to which version of their work.
- **Inputs → outputs:** Explicit project, import, scenario, pack and evidence
  revisions → local timeline and inspectable snapshots.
- **Logic/model:** Immutable revision IDs, timestamps, linked source and
  provenance with migration/retention rules; no claim of authenticated author.
- **Failures/security:** Interrupted writes, corrupt storage or deleted
  snapshots surface recovery choices; separate sample history from user history.
- **Acceptance/tests:** Edit, reimport, reload, delete and backup/restore preserve
  valid links; stale evidence is flagged, not silently rebound.

#### D06 — AI assistance (deferred)

- **Problem/journey:** A user may want help explaining a policy or drafting
  tests; first verify the deterministic workflow meets its needs.
- **Inputs → outputs:** Explicitly selected context and consent → clearly
  attributed draft with uncertainty and human review, never a security verdict.
- **Logic/model:** Provider, model, selected data, consent and response revision
  must be recorded; no provider or implementation is selected in Phase 0.
- **Failures/security:** Unknown provider, refusal, outage or disallowed egress
  leaves core workflows functional; no silent transmission or automatic SQL.
- **Acceptance/tests:** Separate threat/consent review before any provider
  integration; confirm opt-out causes no requests, disclosure matches payload
  and unreviewed output cannot become a verified finding.

## 5. Cross-module measurable gates

These are product-level Phase 0 acceptance targets for a future implementation plan:

| Gate | Measure / test |
| --- | --- |
| Blank-first | On a fresh browser profile, user workspace has exactly 0 project, suite, scenario, run and evidence records; no sample result is visible. |
| Sample isolation | Automated workspace-boundary tests exercise switching, reload, reset and deletion; zero sample records appear in user-scoped lists, summaries, runs or reports. |
| Provenance completeness | 100% of rendered observations, run results, evidence assertions and exported report rows expose a source and execution mode; unsupported source is an error, not a default. |
| No remote access | Browser runtime and optional CLI integration tests observe no telemetry/upload/hosted database/remote execution request; CLI rejects remote targets before database action. |
| Execution consent | 100% of local execution attempts require explicit pack and target selection; any destructive reset requires separate exact-target confirmation. |
| Conservative outcomes | Property/table-driven tests prove unknown, missing, partial, skipped, unmatched, contradictory, privileged, incomplete or stale evidence cannot be a pass. |
| Import honesty | Parser corpus covers supported and unsupported input; every unsupported statement is diagnosed and a warning never silently becomes a parsed fact. |
| Report separation | No generated report or metric combines demo simulation with imported execution evidence. |
| Reproducibility | Identical parser inputs and test-pack inputs produce identical structured results/bytes, excluding explicitly variable timestamps/metadata. |
| Accessibility/usability | Critical paths usable by keyboard; first-time users in moderated testing can identify blank vs sample, generated vs executed, and the limits of “parsed pass” without coaching. Establish numeric usability targets before implementation; do not invent a baseline from this audit. |

## 6. Decisions to retain for later phases

Phase 0 makes the constraints above explicit but does not approve implementation. Before work on
the optional companion CLI, require a separate design, threat model, security review, target
isolation specification, consent UX review, and owner approval. Before changing browser
persistence or blank-first defaults, specify migration/recovery for the existing seeded
workspace and protect existing user-created local records. Before introducing accounts,
teams, telemetry, hosted processing, live/remote access, AI services or certification language,
require a new product and security decision; they are outside this scope.
