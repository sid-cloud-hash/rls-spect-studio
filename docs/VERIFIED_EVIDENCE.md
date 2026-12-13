# Verified execution evidence

Status: local parsing and reporting only. RLSpect Studio imports execution output as
text; it never runs the pack, connects to a database, or uploads the artifact.

This document describes the evidence pipeline added in Phase 6 and hardened through Phase 6.3:
how pgTAP / pg_prove output and RLSpect JSON exports are parsed, matched to authored
scenarios, bound to a generated pack, classified, stored, re-verified and reported. Phase 6.3
removed the known false-pass paths: TAP integrity contradictions are typed issues, the JSON
target can never override the embedded raw TAP, legacy JSON never passes, and stored passes
are re-derived from their raw TAP when state loads. It is written to be read before trusting a
"passed" badge.

## What "verified" means here

A record is **executed** only after a real artifact is imported and parsed. A generated
pgTAP pack remains labelled **unexecuted** until then. Importing an artifact gives four
separate, deliberately modest claims:

| Claim | What supports it | What it does not prove |
| --- | --- | --- |
| File integrity | SHA-256 recomputed from the exact imported bytes | Who produced the file, or that it was not altered before import |
| Parsed test correctness | Fixed TAP rules, typed integrity issues and strict scenario-id matching | That the database actually behaved that way |
| Self-declared execution target | The artifact's own `# target:` line, never the JSON environment field | That execution really happened on a local disposable stack |
| Parsed assertions passed | A complete, fully matched plan with no integrity issue, a self-declared local target and an exact pack-hash match | Security of the database, untested tables or policies, or environment honesty |

The UI uses the phrase **"Parsed assertions passed"**, not "verified secure" or
"certified". The target is shown as **self-declared local** with the explicit note
"Environment not independently authenticated". A hash proves file integrity after import,
not authenticity of the execution environment. Nothing in this document should be read as
cryptographic proof of execution.

### The passed gate

A record can reach `passed` only when **all** of these hold:

1. the artifact self-declares a local / disposable target (`# target:` header);
2. an imported project and its suite are selected at import time;
3. a pgTAP pack can be generated for that suite right now;
4. the artifact declares the SHA-256 of that pack (`# test-pack-sha256:`), and it equals the
   hash this browser computes from the generated SQL;
5. the run is complete: plan present, assertion count equals the plan, no bails, skips,
   TODO unknowns, missing, unknown-id, ambiguous or unlisted assertions, and no duplicate
   assertion numbers;
6. the parser recorded no typed integrity issue (contradictory summaries, failed subtests, a
   `Result: FAIL`, repeated or conflicting plans, summary/plan mismatches, mixed or
   out-of-order numbering, conflicting target or pack headers, hosted hints, and similar);
7. for a JSON re-import, the JSON carries a complete recorded pack identity — recorded pack
   SHA-256, project id and suite id — and the recorded hash equals the recomputed pack hash.

Any missing or mismatched condition degrades the record to `incomplete`; assertions are
still parsed and shown, but the record is never presented as a pass. An artifact whose
target is **unstated** or **self-declared hosted** can never pass, even with a matching
pack hash.

## Supported formats

| Input | Detection | Notes |
| --- | --- | --- |
| TAP stream | `ok` / `not ok` lines and/or `1..N` plan | Primary format from `supabase test db`, `pg_prove` or `psql -f tests.sql` |
| pg_prove summary | `Files=…, Tests=…`, `Result: pass/fail`, `<file> .. ok` | Summary-only output yields zero assertions and can never be `passed` |
| RLSpect evidence JSON | `"format": "rls-spect-evidence/v1"` | Re-verified by re-hashing the embedded `rawTap` |

Accepted extensions: `.tap .txt .log .out .test .prove .json`. Files up to 1,500,000 bytes
and 2,000 assertions are accepted. Empty, binary-looking (NUL byte or >5% control
characters) and oversized files are rejected before hashing. File names are sanitized to
160 characters and control characters are stripped.

## Parsing rules

The parser (`src/lib/evidence/tap.ts`) is a fixed set of line rules; it never invents an
assertion.

- **Assertions** — `ok N - description` and `not ok N - description`, with optional number
  and dash. More than 2,000 assertions sets an error and caps the record.
- **Plan** — `1..N`, optionally followed by `# SKIP` / `# TODO`. A second, conflicting plan
  is a warning and forces `incomplete`. A missing plan forces `incomplete`.
- **Bail out** — `Bail out! reason` is recorded and forces `incomplete`.
- **Directives** — `# SKIP` marks the assertion `skip` (never a pass). `# TODO` marks it
  `unknown` (never a pass).
- **Diagnostics** — `# have: …` and `# want: …` are attached to the preceding assertion and
  shown in failure details and reports.
- **Metadata** — comment headers are read from these keys (aliases in parentheses):
  `supabase-cli` (`supabase`), `postgres` (`postgresql`), `pgtap`, `executed-at`
  (`executed`, `timestamp`), `target`, `test-pack-sha256` (`pack-sha256`),
  `artifact-sha256`. Hashes must be 64 hex characters or the header is ignored with a
  warning.
- **Artifact hashes are never accepted as authentication.** The artifact SHA-256 is always
  recomputed from the imported bytes. A `# artifact-sha256:` header inside the file is
  recorded only as a declared value; a file cannot authenticate its own complete contents,
  so the declared value never replaces the recomputed hash. If present, a warning states
  that it was ignored for verification.
- **Summary lines** — `Files=…, Tests=…`, `Result: pass|fail`, `All tests successful`,
  `<file> .. ok|dubious`, `Failed X/Y subtests` are recognised for pg_prove output. A later
  success never outvotes an earlier `Result: FAIL`, a failed subtest or a dubious file.
- **Ignored lines** — TAP version lines, timing, psql notices, DDL/DML echoes and similar
  are skipped; a count of unrecognised lines is reported as a warning.
- **Garbage input** — a file with no assertion, plan or pg_prove summary produces an error
  and is classified `invalid`.
- **Hosted hints** — any mention of `supabase.co`/`supabase.in` or `db.<ref>.supabase.` is a
  typed integrity issue. Once seen, it cannot be cancelled by a later local target header;
  the target stays `self-declared-hosted`.

### Fail-closed integrity issues

The parser returns `ParsedTap.integrity`: a typed list of `{ code, message }` entries, not
strings to match. Any entry forces the record to `incomplete` and the deterministic
classification happens after every line has been read, so no later line can repair an earlier
contradiction. Codes:

| Code | Trigger |
| --- | --- |
| `contradictory-summary` | Two `Files=…, Tests=…` summaries disagree, or a success summary is recorded after a failure |
| `result-fail` | A `Result: FAIL` line |
| `failed-subtests` | `Failed X/Y subtests` with a non-zero count |
| `dubious-result` | `<file> .. dubious` |
| `repeated-plan`, `conflicting-plan` | A second `1..N` plan line (identical or different) |
| `summary-plan-mismatch` | The summary's test count differs from the plan count |
| `assertion-number-duplicate`, `assertion-number-missing`, `assertion-number-out-of-range`, `assertion-number-out-of-order`, `assertion-number-mixed` | Assertion numbering problems |
| `conflicting-target`, `conflicting-pack-hash` | Two metadata headers of the same kind declare different values (the first value wins) |
| `hosted-target` | A hosted endpoint appears anywhere in the artifact |
| `bail-out` | `Bail out! reason` |

The parser keeps every parsed assertion; the integrity issue only blocks the pass status.

RLSpect JSON imports re-parse the embedded `rawTap`; nothing else in the JSON is trusted
for status, totals, assertions or environment. If the embedded artifact hash does not match
the embedded TAP, the record is `invalid`. A JSON record without `rawTap` cannot be
re-verified and is forced `incomplete`. The target is derived only from the raw TAP's own
`# target:` header: a JSON `environment.targetClass` that disagrees with it (for example,
"local" while the raw TAP carries a hosted endpoint) is a contradiction that forces
`incomplete`, and the raw TAP is always the displayed value. Legacy JSON exports without a
recorded pack SHA-256, project id and suite id still import for inspection, but they can
never pass, even when the current selection would otherwise match.

## Assertion-to-scenario matching

Matching is strict and id-based. An assertion is attributed only when its description
contains `Scenario <id>:` with an id authored in the selected suite.

| Situation | Classification | Effect on record status |
| --- | --- | --- |
| Exactly one assertion for an authored id | `matched` | Counts as that scenario's evidence |
| Description has no `Scenario <id>:` tag | `unlisted` | Forces `incomplete` |
| Id not in the selected suite | `unknown-id` | Forces `incomplete` |
| Same id in more than one assertion | `ambiguous` | Forces `incomplete`; scenario marked `unknown` |
| Authored scenario with no assertion | `missing` | Forces `incomplete` |
| Duplicate assertion numbers | warning | Forces `incomplete` |

Ambiguous ids are never resolved by guessing at table/operation heuristics; the UI asks for
manual review. Every parsed assertion stays visible even when it cannot be attributed.

## Record status definitions

Classification (`classifyExecution` in `src/lib/evidence/engine.ts`) is pessimistic: the
first matching rule wins, and the pack-binding checks run before any result can be called a
pass.

1. **invalid** — parse errors, a tampered embedded artifact (RLSpect JSON re-hash mismatch),
   non-RLSpect JSON, more than 2,000 assertions, or no recognisable execution output.
   Invalid records are excluded from verified reporting entirely.
2. **incomplete** — any of the following is sufficient:
   - no selected project or suite, no generated pack, no declared pack hash, or a declared
     pack hash that differs from the recomputed pack hash;
   - a generated pack whose provenance names another project or suite, or a JSON record
     whose recorded pack hash or recorded pack identity conflicts with the current
     selection;
   - no self-declared local target (unstated or hosted);
   - any typed TAP integrity issue: contradictory summaries, a failed subtest, a dubious
     file, `Result: FAIL`, repeated or conflicting plans, a summary/plan count mismatch,
     duplicate/missing/out-of-order/out-of-range/mixed numbering, a run whose assertions are
     entirely unnumbered, conflicting target or pack-hash headers, a hosted hint or a bail
     out;
   - a JSON environment target that contradicts the raw TAP, or a JSON record without a
     complete recorded pack identity (recorded pack SHA-256, project id and suite id);
   - a bail out, missing plan, fewer assertions than the plan declares, no authored
     scenarios to match;
   - unknown-id, ambiguous or unlisted assertions, missing scenarios, duplicate assertion
     numbers, any skip or TODO unknown;
   - summary-only output, or JSON without `rawTap` that cannot be re-verified.
3. **failed** — the binding and target gates pass, but at least one assertion result is
   `fail`. A single failure can never be presented as a pass, even when every other
   assertion agrees.
4. **passed** — a bound, complete run: self-declared local target, selected project and
   suite, generated pack, declared pack hash equal to the recomputed hash, a positive plan
   exactly equal to the assertion count, assertions numbered 1..plan in order without gaps,
   every assertion passing, zero failures, skips, unknowns, missing, unknown-id, ambiguous
   or unlisted assertions, no duplicate assertion numbers, no typed integrity issue, and —
   for JSON — a complete recorded pack identity whose hash matches. A pass still only
   covers the assertions in this artifact.

Older stored records are re-classified when state loads. A stored `passed` record is kept only
when its stored raw TAP is complete and re-parses to the same plan, assertion count and
assertion details, carries a self-declared local target, declares the matching pack hash and
has a recorded pack identity. Ingestion and the loader share one completeness rule
(`tapCompletenessProblem`): the plan must be a positive integer, the parsed assertion count
must equal it exactly, and the assertion numbers must be the ordered sequence 1..plan. A
stored pass whose raw TAP declares `1..3` while only two numbered assertions were captured is
therefore downgraded even when the stored plan, totals and scenario records agree with the
edited TAP. The recorded `packIdentity.projectId` must also match the `projectId` of the
recorded suite, the suite id must identify that exact suite, and the scenarios used to
reconstruct evidence are only those belonging to that suite and project. A stale, moved,
missing or mismatched suite/project relationship cannot preserve a pass. The loader also
re-derives scenario attribution from the raw TAP and the current authored inventory for that
suite: every assertion must map to exactly one scenario, every authored scenario must have
exactly one passing assertion, and stored scenario ids, match classifications, assertion
results and record order/count must match the derived records exactly. Omitted, duplicated,
reordered or reworded records, a wrong scenario id, a rewritten match classification, or a
stored record whose raw TAP is missing or truncated all become `incomplete` with a
"Reclassified as incomplete on load" warning that names the problem. Totals are recomputed
from the raw TAP; an edited status, total or assertion list cannot survive a reload. The
scenario evidence is not rewritten, and an `incomplete` record is never upgraded to `passed`
on load. `localStorage` is local, editable storage — this revalidation catches inconsistency,
not a determined editor, and is not tamper-proof storage.

Totals report `total` (plan when present), `passed`, `failed`, `skipped`, `unknown` and
`missing`. `unknown` counts assertions whose result could not be decided (a TODO
directive). Scenario records that could not be attributed are counted separately as
`unknown` status rows and are not folded into the assertion totals.

## Integrity model

Every imported record stores:

- a unique execution id `EVD-<UTC timestamp>-<first 6 hex of artifact hash>`;
- the source file name, detected format, byte size and the SHA-256 recomputed from the
  exact imported text;
- the SHA-256 of the generated pack's SQL when a pack can be generated, plus any
  `test-pack-sha256` header the artifact declared;
- the pack identity (project id/name, suite id/name, generated SQL file name) when the
  import was made against a project and suite;
- the self-reported environment: Supabase CLI, PostgreSQL and pgTAP versions, the target
  classification and the declared execution timestamp;
- the plan, parsed assertions, per-scenario records, warnings and errors;
- a raw excerpt, and the full raw text when it is at most 32,000 characters, so the JSON
  export can be re-hashed and re-parsed.

Target classification is derived only from the artifact's own `target` header. Hosted terms are
checked first, as whole words (hosted/remote/production/prod) or `supabase.co`/`supabase.in`, and
yield `self-declared-hosted`, so a mixed declaration such as `remote prod db.localhost` is never
local. Otherwise a standalone local term (local/localhost/disposable/127.0.0.1 — not part of a
longer host name such as `localhost.example.com`) yields `self-declared-local`; anything else is
`unstated`. TAP lines are parsed with linear scans (the `# SKIP`/`# TODO` directive search no
longer uses a backtracking regex), so pathological whitespace cannot stall the import. Only a
self-declared local target can reach `passed`; an unstated or hosted target is
`incomplete`. The declaration is never described as independently verified.

### Artifact hash handling

The artifact SHA-256 is calculated directly from the imported bytes, before any parsing
result is stored. Earlier builds suggested inserting a file's own hash into its TAP
contents; that guidance has been removed. A file cannot contain a trustworthy hash of
itself, and a user-provided hash is not authentication. If an older artifact still carries
`# artifact-sha256:`, the header is shown only as a declared value and a warning explains
that it was not trusted.

### Pack binding

A record is bound only when the import had a selected project and suite, a pack could be
generated, and the artifact both declares `# test-pack-sha256:` and matches the hash
computed from the currently generated pack SQL. The generated pack must also carry
provenance for the selected project and suite: a pack generated for another project or
suite is rejected even when its SQL hash happens to match. On JSON re-import, a recorded
`pack.sha256` or a recorded `pack.identity` that names a different pack or a different
project/suite also forces `incomplete`; conflicting metadata is never outvoted by another
matching hash. Assertions from a different suite never borrow this binding: unknown scenario ids stay unmatched and force `incomplete`. Legacy JSON that omits the pack block
still imports, but missing metadata never upgrades a record to `passed`. The generator also
enforces scenario ownership: a scenario that belongs to another project or suite is excluded
with the `foreign-scenario` code, is never emitted under the selected pack's provenance, and
is not listed in the pack's `scenarioIds`.

### Hash re-verification

The detail page recomputes the current pack's SHA-256 and compares it with the recorded
pack hash. Match and mismatch are shown explicitly, together with the standing note that a
hash proves file integrity after import, not who ran the file or where. Exporting a record
writes `rls-spect-evidence/v1` JSON containing `source.sha256`, `pack.sha256` (recomputed),
`pack.declaredSha256` (what the artifact declared), the parsed assertions and `rawTap`;
re-importing it re-hashes and re-parses the raw text and reports a mismatch as `invalid`.
The re-import also compares the recorded `pack.sha256` and `pack.identity` with the pack
generated for the current selection; a conflict is `incomplete`, not a pass. Older exports
that contain only `format`, `source` and `rawTap` still import: they are treated as
`incomplete` because they lack target and pack binding.

## Security and privacy boundaries

- Files are read with the browser `File` API and processed in memory. Nothing is uploaded,
  executed, sent to an AI service or written to a database.
- The artifact is never executed; only text parsing happens.
- Size, extension and binary checks run before hashing; the raw text is retained only up
  to 32,000 characters.
- File names are sanitized; all untrusted strings (assertion descriptions, have/want
  diagnostics, identifiers) are HTML-escaped in the app and in exported reports.
- Reports contain no credentials, connection strings, raw SQL of the customer database or
  environment secrets. Only the generated pack file name and the parsed metadata above are
  included.
- Records live in `localStorage` under `rls-spect-studio:v1` (schema version 3). Only the newest
  50 records are kept, so the history stays inside the browser's storage quota. Removing a
  record clears local state only and cannot undo any real execution.

## Deterministic insights

`InsightsProvider` is the seam for future assistance. This build ships one provider,
`deterministic-v1`, with `requiresNetwork: false` and `basis: 'deterministic'`:

- explains failed assertions in the direction of the authored expectation (allowed but
  expected denied, or denied but expected allowed) with common causes;
- flags missing scenarios, unknown ids, ambiguous ids and unattributed assertions;
- groups repeated failures per table;
- notes incomplete environment metadata;
- gives one scope reminder per run.

Every suggestion carries `INSIGHT_DISCLAIMER`, is marked advisory, includes SQL that is
labelled "Suggestion only", and is never written back over recorded results. No paid AI API
is used. A future provider can be injected through `generateInsights(evidence, provider)`
without changing the evidence model.

## Reports

Reporting has two separate paths that never mix:

| | Demo report | Verified execution report |
| --- | --- | --- |
| Source | Simulated demo runs | One imported artifact |
| Badge | `DEMO · SIMULATED DATA` | `VERIFIED EXECUTION · IMPORTED ARTIFACT` |
| Route | `/app/reports` | `/app/reports?type=verified` |
| Invalid evidence | n/a | Excluded by design |

The verified report includes pack identity and hashes, result breakdown, environment
(self-reported), failed checks with have/want diagnostics, the assertion table, scenario
outcomes, parser warnings, deterministic observations with SQL and a limitations list. It
can be printed to PDF through the browser dialog or downloaded as standalone HTML; the
same record can be exported as JSON evidence. There is no conversion path from a demo
report to a verified report.

## Manual verification workflow

1. Open `/app/evidence`, select the imported project and suite, and use **Copy local evidence
   metadata**. This copies two lines: `# target: local disposable Supabase stack` and
   `# test-pack-sha256: <hash of the currently generated pack>`. The hash changes if the
   checks, identities or generator change; copy it again after any edit.
2. Run the generated pack yourself in a disposable local Supabase stack, for example
   `supabase test db --debug > run.tap` (or the generated SQL directly with `psql`).
   Prepend the copied lines to that output. Do not insert an artifact hash into the file;
   the studio calculates it from the imported bytes. Import the file here — nothing leaves
   the browser.
3. Read the banner and status before anything else. `passed` requires a self-declared local
   target, a matching pack hash and a complete, fully matched plan; `failed`, `incomplete`
   and `invalid` are all shown with their reasons.
4. Review the scenario evidence table: every authored scenario must show `matched` plus a
   `passed` status for a pass to mean anything.
5. Check the execution identity panel: recomputed artifact hash, size, plan, pack hash and
   declared hashes. "Declared" means the artifact said so; it is not independent proof.
6. Treat the environment values as self-reported. Confirm them against your own capture
   notes if they matter.
7. For failures, read the have/want diagnostics and the deterministic observation; fix the
   policy or the expectation, regenerate the pack if scenario ids changed, and rerun.
8. Open `/app/reports?type=verified` to export the HTML report and JSON evidence for
   archiving.

## Test coverage

The evidence tests live next to the code:

- `src/lib/evidence/tap.test.ts` — parsing of complete TAP, directives, bail out,
  summary-only, garbage, conflicting plans, malformed hashes and hosted hints, plus the
  fail-closed integrity suite: a `Result: FAIL` that all later lines call passing, failed
  subtests, dubious files, repeated/conflicting plans, summary/plan mismatches, six
  numbering codes including entirely unnumbered assertions, first-wins target/hash headers
  and a hosted hint that a later local header cannot cancel.
- `src/lib/evidence/engine.test.ts` — passed/failed/missing/duplicate/unknown/unlisted
  runs, incomplete plans, skips and duplicate numbers; passing assertions with no target,
  a self-declared local target, a hosted target, a missing or mismatched pack hash, and no
  selected project or suite; artifact hash recomputation instead of a self-declared hash;
  JSON export/re-import round-trips, tampered JSON, conflicting recorded pack hashes and
  identities, forged JSON status/totals, older JSON exports, a JSON environment that
  contradicts the raw TAP, JSON missing any part of the recorded pack identity, and
  fail-closed ingestion of contradictory TAP; rejected inputs and the assertion cap.
- `src/lib/demoState.test.ts` — validation and migration, interrupted-run recovery, and
  load-time revalidation: a complete stored pass is preserved, while a stored pass with
  edited derived fields, truncated or missing raw TAP, a removed/duplicated/reordered record,
  an unknown scenario id, a rewritten match classification, edited totals or an older rule is
  downgraded to `incomplete`; an incomplete record is never upgraded.
- `src/lib/pgtap.test.ts` — generation shape, the runtime preflight (existence, relkind,
  RLS, effective role/ownership, trigger/rewrite-rule and privilege checks that are not
  pgTAP assertions), the exact denied-INSERT message, one preflight per table with quoted
  identifiers, and exclusion of foreign scenarios.
- `src/lib/insights.test.ts` — failure direction, missing/unknown/grouping insights and
  evidence immutability.
- `src/lib/verifiedReport.test.ts` — report contents, escaping, invalid-evidence rejection,
  pack/target language and file names.
- `src/app.smoke.test.tsx` — route rendering for the evidence list, a missing record and
  the verified report tab.

## Limits, restated

- A hash is not proof of execution, authorship or environment honesty.
- The target is a declaration by the artifact's author, not an authenticated fact.
- `localStorage` is local and editable. Load-time revalidation catches stored records that
  disagree with their raw TAP or the authored scenario inventory, but it is not tamper-proof
  storage and it does not authenticate the author.
- The pgTAP runtime preflight checks catalog conditions before fixtures, including whether
  `authenticated` can bypass RLS, effectively owns the table, or would be masked by an
  enabled user-defined trigger or non-`_RETURN` rewrite rule. It does not certify the policy's
  intent, and it conservatively refuses trigger- or rule-based schemas.
- One pack is not a database certification. Untested tables and policies remain untested.
- Static pack-generation eligibility rules (see [PGTAP_EXPORT.md](PGTAP_EXPORT.md)) can
  exclude scenarios; excluded scenarios are not evidence of any kind. Anonymous checks are
  excluded because anon grants are not visible in the static import.
- Parsing supports the documented TAP subset. Unrecognised lines are reported, never
  interpreted, and an unparsable file is `invalid`, not `passed`.
