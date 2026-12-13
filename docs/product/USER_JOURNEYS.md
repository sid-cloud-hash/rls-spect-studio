# RLSpect Studio — Phase 0 user journeys

- Status: product definition; proposed, not implementation authorization
- Companion: [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md)
- Scope: browser-local-first product with optional local companion CLI only as a future,
  separately approved path

The journeys below describe intended behavior, not a claim that the current application
implements it. They start from the repository's real capabilities and limitations: static SQL
parsing, deterministic fictional demo runs, unexecuted pgTAP export, browser-parsed imported
evidence, local reports, and no database connection in the browser. The current repo seeds
fictional projects and results; the target first-run journey below deliberately requires a
blank user workspace and an opt-in, separate sample workspace.

## Actors and language

- **Developer:** authors expected access and inspects static schema/policy metadata.
- **Reviewer:** follows provenance and assesses a particular imported artifact.
- **Sample learner:** explores fictional data; cannot mistake it for their own project.
- **Local operator:** a developer who may later choose an optional local CLI path for a
  disposable isolated local target.
- **Expected access:** authored intent, not an observation.
- **Static import:** metadata parsed from selected SQL text; never a runtime result.
- **Demo result:** fictional deterministic simulation; not a result from a user's project.
- **Generated pack:** SQL text explicitly labelled unexecuted.
- **Imported evidence:** parser output derived from bytes selected by the user. A self-declared
  local target is not independently authenticated.
- **Parsed pass:** complete matching assertions passed parser rules; not a database security
  verdict.

## Journey 1 — Start with a genuinely blank user workspace

**Modules:** M01, M02, M03, M21, M22

1. Developer opens the app in a fresh browser profile.
2. The entry screen explains local-first behavior and presents two distinct choices:
   **Start with a blank workspace** (default) and **Explore fictional sample** (explicit).
3. Developer chooses blank. Overview shows no project, runs, scenarios or evidence and offers
   actions to create a project, import static SQL, or open sample separately.
4. Developer creates a project, or leaves the workspace empty and exits.
5. If local persistence is enabled, the UI explains that the data remains in browser-local
   storage and is editable by the device owner. The user can disable it or export a local
   backup.

**System response:** Never populate the user workspace with fixtures, demo outcomes, example
evidence, or silently copied sample projects. Empty counts are actual counts; no agreement
percentage is displayed when there are no decided checks.

**Failure/edge paths:** If local storage is blocked, clearly say that the session may not
survive reload; keep the session usable if possible. If existing state is corrupt or from an
unsupported future version, offer export/recovery/reset options and do not replace it with a
sample or claim it was restored.

**Done when:** Developer can explain whether their workspace is blank or sample and can find
their first step without seeing a fictional “real” observation. Test fresh profile, reload,
disabled persistence, corrupt state and sample-navigation boundary.

## Journey 2 — Explore sample without contaminating work

**Modules:** M01, M02, M12, M13, M14, M19, M21, M22

1. User explicitly opens the fictional sample workspace from the entry screen or help.
2. A persistent sample label states that names, policies, identities, observations and reports
   are fictional. Every sample result identifies `demo-fixture` or `demo-simulation`.
3. User inspects the overview, matrix, sample run history and report; optionally starts a
   deterministic demo simulation.
4. User returns to the user workspace through a visible workspace switcher.
5. User may reset the sample without deleting user projects, or reset user data only through a
   distinct confirmation.

**System response:** Sample workspace has its own lists, summaries, run IDs and report context.
There is no merge, hidden copy, or “make this my evidence” shortcut. Demo outputs cannot be
imported as execution evidence or counted in verified reports.

**Failure/edge paths:** An attempt to navigate directly to an unknown sample record shows a
sample-scoped not-found state. If sample fixtures fail to load, show a sample error; do not
reuse user state under a sample badge.

**Done when:** Workspace isolation tests cover direct URLs, filters, switching, reload, export
and reset. No sample item appears in any user-workspace count/report; repeated equivalent demo
runs yield deterministic outcomes.

## Journey 3 — Create an expected-access plan before testing

**Modules:** M03, M04, M07, M08, M09, M10, M11, M21

1. Developer creates/selects a local project and identifies the schema context they intend to
   review.
2. Developer creates a suite for a focused boundary, such as “customer row isolation”.
3. Developer creates scenarios one at a time: table, operation, identity kind, expected
   allow/deny, rationale and evidence notes.
4. Developer opens suite detail and matrix to review coverage by identity and operation.
5. Deterministic suggestions can call out missing assertions or unknown references, but show
   the rule and are not an AI or vulnerability verdict.

**System response:** The authored expected value remains separate from observation; new
scenarios are unrun/unknown. Empty suite and uncovered operation remain visible. Privileged
identities are marked as privileged context and cannot count as user-access passes.

**Failure/edge paths:** A deleted project, suite mismatch, unknown table or identity cannot be
silently repaired with defaults. Duplicate scenario ambiguity is flagged for human review.
Save failures leave a visible error and preserve form inputs where safe.

**Done when:** Scenario CRUD and referential-integrity tests pass; creating or editing an
expectation does not create an observation; classifier tests cover all operations,
allow/deny, unknown/unrun, partial evidence and privileged identities.

## Journey 4 — Import migrations as static metadata

**Modules:** M04, M05, M06, M08, M09, M21

1. Developer selects one or more local `.sql` migration files.
2. Before parsing, UI states that file text stays local, is parsed as text, is not executed, and
   is not sent to a database or service. Limits are disclosed.
3. Parser builds a preview: tables/columns where supported, explicit RLS state, policy
   definitions/events, source file/line, parsed/unsupported statements, and warnings.
4. Developer reviews diagnostics and explicitly confirms creating a static-import project.
5. Developer authors expected-access scenarios using the imported table metadata. Static
   policy coverage suggestions are labelled as suggestions and never assert correctness.

**System response:** Import provenance says which files and parser outcome informed the
inventory. “Not found” RLS is not “disabled”; unsupported statements make snapshot limits
prominent. Policies remain inert text. No runtime observation is created.

**Failure/edge paths:** Wrong extension, binary/empty file, duplicate filename, oversized
batch, malformed supported statement, or unsupported grammar yields a diagnostic. Whole-batch
limit errors do not create a partial project. A policy referencing a table not defined in
supplied files is shown as an incomplete inventory, not discarded.

**Done when:** Parser corpus verifies known syntax, source lines, file order, limits and
unsupported statements. Import-before-confirmation creates no project; no code path executes
SQL or sends selected file content over the network; imports do not become evidence.

## Journey 5 — Inspect the matrix and a deterministic demo run

**Modules:** M02, M08, M10, M11, M12, M13, M14, M19

1. Sample learner chooses a sample suite, reviews the authored expected checks, and starts a
   visibly labelled demo simulation.
2. Run detail shows progress and then a ledger with each expected result, fictional observed
   result, classification, evidence tier and demo provenance.
3. User filters for mismatches, review items, untested checks or privileged context.
4. User follows a matrix cell or insight to the exact scenario; a report can be generated for
   this completed demo run only.

**System response:** Simulator is deterministic and does not contact a database. Agreement is
calculated only from decided pass/mismatch checks; review and privileged/untested rows are
outside the denominator. Review is not silently treated as pass or failure. Report repeats
scope and demo limitations.

**Failure/edge paths:** Empty suites cannot run; interrupted runs remain incomplete. Missing
fixture/identity or unknown observation stays in review. Failed clipboard/download actions
state that no export occurred.

**Done when:** Simulator determinism, run lifecycle, classification denominators, interrupted
run behavior and report provenance tests pass. No simulator route performs database or network
access.

## Journey 6 — Generate an unexecuted pgTAP pack

**Modules:** M05, M06, M07, M08, M09, M15, M21

1. Developer imports or selects a supported static inventory and selects the exact project,
   suite and scenario set.
2. Generator preflight evaluates whether the facts needed for each assertion are provable.
3. Preview lists included assertions and every excluded scenario with a reason; the user
   reviews it.
4. User downloads generated SQL and README. Both clearly state `UNEXECUTED`, exact project and
   suite, scenario scope, prerequisites and limitations.
5. User can return to authoring or evidence import; download itself does not create a run or
   imply execution.

**System response:** Generator is deterministic for stable inputs, outputs no credentials or
connection strings, and refuses uncertain fixture/security cases rather than guessing. The
browser does not execute the pack.

**Failure/edge paths:** No eligible assertions, incomplete schema, unsupported keys or policy
shape, stale inventory, cross-suite scenario, or generation error results in a blocked state or
explicit exclusion; it never silently creates an empty “passing” test.

**Done when:** Golden tests cover exact generated content/hash and eligibility/exclusion
reasons; download creates no observation; no generated output contains a secret or remote
endpoint.

## Journey 7 — Optional, explicitly consented local execution

**Modules:** M15, M16, M17, M18, M21, M22

This journey is a future proposal only. The repository currently documents browser-side
generation and import, with the user otherwise running a downloaded pack themselves; no
companion CLI is established by this requirements document.

1. Operator chooses a generated pack in the local companion CLI and reads the scope, target
   identity, whether reset is needed, and what will be destroyed.
2. CLI validates the exact disposable local environment. It refuses to proceed if the target
   is hosted/remote, ambiguous, unisolated or cannot be verified.
3. Operator gives explicit consent to execute this pack. If a destructive reset is required,
   operator separately confirms the exact local project/stack and reset consequence.
4. CLI executes only the generated pack in that isolated disposable target, captures output
   locally, reports exit and cleanup status, and never falls back to another target.
5. Operator imports the resulting artifact through the browser evidence parser and checks
   that the pack hash and exact project/suite/scenario identity match.

**System response:** No execution begins before affirmative consent and local-target checks.
Abort, preflight failure, timeout or cleanup failure cannot be recorded as passed. Browser
keeps generated pack and imported output distinct.

**Failure/edge paths:** Remote endpoint hint, missing consent, unrecognized target, unexpected
project identity, failed disposable isolation, mismatched pack hash, interrupted process, or
failed cleanup blocks pass status; destructive steps stop rather than retry against another
database.

**Done when:** A future design has independent security review and opt-in acceptance. Tests
prove no database action without consent, no remote access under hostile target inputs,
separate reset confirmation, abort behavior and non-passing interrupted/unclean runs. Until
then, product UI must not advertise this module as available.

## Journey 8 — Import and review execution evidence

**Modules:** M15, M17, M18, M20, M21, M22

1. Reviewer selects the imported project/suite and the artifact file (TAP, pg_prove or
   supported RLSpect JSON). The UI explains that it parses locally and cannot authenticate the
   source environment.
2. Parser recomputes artifact SHA-256, recognizes supported assertions/plan/summary metadata,
   matches only explicit scenario IDs, compares the declared pack hash to the current
   generated pack, and records self-declared target class.
3. Reviewer inspects each assertion, matching state, missing scenario, integrity issue,
   warning, and environment declaration.
4. Evidence record is stored separately from demo run history; the ledger can be revisited or
   removed.
5. If evidence JSON is exported and re-imported, raw TAP is re-parsed; stored status/totals are
   not trusted.

**System response:** A pass requires the documented complete plan, exact ordered assertion
set, all assertions matched and passed, no integrity issue, selected project/suite/pack
identity, matching pack hash, and a self-declared local target. Wording remains
“Parsed assertions passed”; it explicitly says target is unauthenticated. No claim exceeds the
assertions and pack.

**Failure/edge paths:** Missing/contradictory plan, summary-only artifact, skip/TODO, bailout,
failed assertion, duplicate/out-of-order numbering, unknown/unlisted/ambiguous ID, missing
scenario, hosted hint, unstated target, missing raw TAP, stale/changed pack, edited JSON,
oversize input or parse error cannot pass. Parsed details can still be shown as incomplete
where safe.

**Done when:** Adversarial parser tests cover each downgrade condition; altered local status
and totals are recomputed; imported evidence never changes demo reports or user-authored
expectations; no file upload occurs.

## Journey 9 — Produce the right report for the right source

**Modules:** M13, M14, M18, M19, M20, M21

1. User selects either a completed demo run or exactly one imported execution artifact.
2. UI labels the source and scope before preview/export.
3. Demo report contains fictional labels and non-certification limits. Evidence report contains
   one artifact's parser status, exact pack/suite identity, assertions, warnings, integrity
   issues, and unauthenticated environment declaration.
4. User previews, prints, downloads, or copies a summary. All export actions remain local and
   user initiated.

**System response:** Report types remain on separate tabs/routes with distinct terms and
counts. Demo runs cannot be aggregated into verified evidence. Evidence report does not imply
that a database is secure, that environment declarations are true, or that untested tables
passed.

**Failure/edge paths:** No completed demo run, no artifact, invalid/stale artifact,
unsupported browser print/download, or clipboard denial results in a clear non-success state.

**Done when:** Snapshot/report tests prove source isolation, safe escaping, exact scope,
provenance and limitation language; invalid/incomplete evidence never yields a parsed-pass
banner.

## Journey 10 — Manage retention, reset, and recovery

**Modules:** M01, M18, M21, M22

1. User reviews whether local persistence is enabled and what is retained.
2. User disables persistence, exports a local backup, removes one evidence record, resets
   sample data, or deletes the user workspace as separate operations.
3. Before destructive action, UI names its exact scope and consequence and asks for
   confirmation.
4. On next load, persisted local state is schema-validated; evidence is revalidated from its
   raw artifact and current authored inventory where possible.

**System response:** Disabling persistence removes app-managed local saved state but does not
claim secure erasure from browser backups, filesystem snapshots or other device-level copies.
Local state is editable and is never treated as trustworthy authentication.

**Failure/edge paths:** Storage unavailable/full, corrupt backup, future state version, failed
delete or failed export receives a distinct status. Recovery never substitutes the fictional
sample for deleted user data.

**Done when:** Tests show each action affects only the named workspace/record; persistence off
does not survive reload; round-trip preserves provenance; tampered evidence is downgraded; UI
does not claim cryptographic deletion or authenticity.

## Cross-journey acceptance checklist

- [ ] Fresh installation opens to a truly empty user workspace; sample use is a separate,
  explicit choice.
- [ ] Switching, direct URLs, summaries, filters, resets and reports cannot cross sample/user
  workspace boundaries.
- [ ] Expected access, static metadata, generated-but-unexecuted packs, demo simulation and
  imported artifacts remain distinct in records and language.
- [ ] Every displayed observation/evidence row includes source and scope.
- [ ] Missing, partial, stale, contradictory, skipped, unmatched, privileged or unauthenticated
  evidence never becomes a security verdict or an unexplained pass.
- [ ] Browser workflows do not connect to databases, execute SQL, upload source/artifacts or
  invoke remote services.
- [ ] Any future local execution is disabled unless separately approved, requires explicit
  pack/target consent and uses only an isolated disposable local target; remote targets are
  refused before action.
- [ ] Tests include empty states, invalid inputs, storage failures, parser limits, interrupted
  execution, report escaping, and provenance/isolation boundaries.
