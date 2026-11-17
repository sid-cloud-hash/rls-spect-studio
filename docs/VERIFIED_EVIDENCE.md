# Verified execution evidence

Status: local parsing and reporting only. RLSpect Studio imports execution output as
text; it never runs the pack, connects to a database, or uploads the artifact.

This document describes the evidence pipeline added in Phase 6: how pgTAP / pg_prove output
and RLSpect JSON exports are parsed, matched to authored scenarios, classified, stored,
re-verified and reported. It is written to be read before trusting a "passed" badge.

## What "verified" means here

A record is **executed** only after a real artifact is imported and parsed. A generated
pgTAP pack remains labelled **unexecuted** until then. Importing an artifact proves three
things and no more:

1. A file with this exact content was selected in this browser (SHA-256 of the bytes).
2. Its assertions were parsed by fixed rules, not guessed.
3. Those assertions matched authored scenario ids in the selected suite.

It does **not** prove who ran the tests, on which machine, against which database, or that
the environment was honest. A hash proves file integrity after import, not authenticity of
the execution environment. Nothing in this document should be read as cryptographic proof
of execution.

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
- **Summary lines** — `Files=…, Tests=…`, `Result: pass|fail`, `All tests successful`,
  `<file> .. ok|dubious`, `Failed X/Y subtests` are recognised for pg_prove output.
- **Ignored lines** — TAP version lines, timing, psql notices, DDL/DML echoes and similar
  are skipped; a count of unrecognised lines is reported as a warning.
- **Garbage input** — a file with no assertion, plan or pg_prove summary produces an error
  and is classified `invalid`.
- **Hosted hints** — any mention of `supabase.co`/`supabase.in` or `db.<ref>.supabase.` is
  reported as a warning.

RLSpect JSON imports re-parse the embedded `rawTap`. If the embedded artifact hash does not
match the embedded TAP, the record is `invalid`. A JSON record without `rawTap` cannot be
re-verified and is forced `incomplete`.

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
first matching rule wins.

1. **invalid** — parse errors, tampered artifact hash, non-RLSpect JSON, more than 2,000
   assertions, or no recognisable execution output. Invalid records are excluded from
   verified reporting entirely.
2. **incomplete** — a bail out, missing plan, fewer assertions than the plan declares, a
   declared pack-hash mismatch, unknown/ambiguous/unlisted ids, missing scenarios,
   duplicate assertion numbers, any skip or TODO unknown, summary-only output, JSON
   without `rawTap`, a self-declared hosted target, or no authored scenarios to match.
3. **failed** — at least one assertion result is `fail`. A single failure can never be
   presented as a pass, even when every other assertion agrees.
4. **passed** — a complete run whose plan is non-null, whose assertion count equals the
   plan, with zero failures, skips, unknowns, missing or unmatched assertions, no duplicate
   numbers, a matching declared pack hash (when declared) and a matching artifact hash
   (when declared). A pass still only covers the assertions in this artifact.

Totals report `total` (plan when present), `passed`, `failed`, `skipped`, `unknown` and
`missing`. `unknown` counts assertions whose result could not be decided (a TODO
directive). Scenario records that could not be attributed are counted separately as
`unknown` status rows and are not folded into the assertion totals.

## Integrity model

Every imported record stores:

- a unique execution id `EVD-<UTC timestamp>-<first 6 hex of artifact hash>`;
- the source file name, detected format, byte size and SHA-256 of the imported text;
- the SHA-256 of the generated pack's SQL when a pack could be generated, plus any
  `test-pack-sha256` header the artifact declared;
- the pack identity (project id/name, suite id/name, generated SQL file name) when the
  import was made against a project and suite;
- the self-reported environment: Supabase CLI, PostgreSQL and pgTAP versions, the target
  classification and the declared execution timestamp;
- the plan, parsed assertions, per-scenario records, warnings and errors;
- a raw excerpt, and the full raw text when it is at most 32,000 characters, so the JSON
  export can be re-hashed and re-parsed.

Target classification is derived only from the artifact's own `target` header:
`self-declared-local` (local/127.0.0.1/localhost/disposable), `self-declared-hosted`
(hosted/remote/production/prod/supabase.co/supabase.in) or `unstated`. A hosted
self-declaration can reach at most `incomplete` — this workbench accepts only local-stack
evidence as verification, and every environment value is labelled self-reported.

### Hash re-verification

The detail page recomputes the current pack's SHA-256 and compares it with the recorded
pack hash. Match and mismatch are shown explicitly, together with the standing note that a
hash proves file integrity after import, not who ran the file or where. Exporting a record
writes `rls-spect-evidence/v1` JSON containing `source.sha256`, the pack hash, the parsed
assertions and `rawTap`; re-importing it re-hashes and re-parses the raw text and reports a
mismatch as `invalid`.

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
- Records live in `localStorage` under `rls-spect-studio:v1` (schema version 3). Removing a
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

1. Generate the pack at `/app/test-pack` and run it yourself in a disposable local Supabase
   stack, for example
   `supabase test db --debug > run.tap` (or the generated SQL directly with `psql`).
2. Return to `/app/evidence`, select the imported project and suite, and import the output
   file. Nothing leaves the browser.
3. Read the banner and status before anything else. `passed` requires a complete, fully
   matched plan; `failed`, `incomplete` and `invalid` are all shown with their reasons.
4. Review the scenario evidence table: every authored scenario must show `matched` plus a
   `passed` status for a pass to mean anything.
5. Check the execution identity panel: artifact hash, size, plan, pack hash and declared
   hashes. "Declared" means the artifact said so; it is not independent proof.
6. Treat the environment values as self-reported. Confirm them against your own capture
   notes if they matter.
7. For failures, read the have/want diagnostics and the deterministic observation; fix the
   policy or the expectation, regenerate the pack if scenario ids changed, and rerun.
8. Open `/app/reports?type=verified` to export the HTML report and JSON evidence for
   archiving.

## Test coverage

The evidence tests live next to the code:

- `src/lib/evidence/tap.test.ts` — parsing of complete TAP, directives, bail out,
  summary-only, garbage, conflicting plans, malformed hashes and hosted hints.
- `src/lib/evidence/engine.test.ts` — passed/failed/missing/duplicate/unknown/unlisted
  runs, incomplete plans, skips, duplicate numbers, declared-hash tampering, hosted target,
  rejected inputs, the assertion cap, JSON round-trip and tampered JSON.
- `src/lib/insights.test.ts` — failure direction, missing/unknown/grouping insights and
  evidence immutability.
- `src/lib/verifiedReport.test.ts` — report contents, HTML escaping, invalid-evidence
  rejection and file names.
- `src/app.smoke.test.tsx` — route rendering for the evidence list, a missing record and
  the verified report tab.

## Limits, restated

- A hash is not proof of execution, authorship or environment honesty.
- One pack is not a database certification. Untested tables and policies remain untested.
- Static pack-generation eligibility rules (see [PGTAP_EXPORT.md](PGTAP_EXPORT.md)) can
  exclude scenarios; excluded scenarios are not evidence of any kind.
- Parsing supports the documented TAP subset. Unrecognised lines are reported, never
  interpreted, and an unparsable file is `invalid`, not `passed`.
