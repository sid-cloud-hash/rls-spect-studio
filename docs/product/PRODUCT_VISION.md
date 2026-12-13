# Product vision

Status: discovery recommendation, 2026-11-30. This is not a claim that the
proposed product exists. See [requirements](PRODUCT_REQUIREMENTS.md), [architecture](ARCHITECTURE_DECISIONS.md),
[threat model](THREAT_MODEL.md), [research](COMPETITIVE_RESEARCH.md), and
[quality baseline](../quality/QUALITY_BASELINE.md).

## Positioning

RLSpect Studio is a local-first PostgreSQL and Supabase RLS engineering
workbench: import your own migrations, express intended access, generate
reproducible tests, and review clearly attributed evidence. It complements
database advisors and general SQL IDEs; it does not certify a database secure.
Primary users are application developers and PostgreSQL engineers building
multi-user products; security reviewers and teams consuming CI artifacts are
secondary users. Validate positioning with users before making commercial claims.

## What exists versus what is proposed

The current React/Vite app starts with fictional fixtures and stores state in
the browser. It imports SQL statically, inventories supported structures and
policies, authors scenarios, simulates runs, exports an unexecuted pgTAP pack,
imports TAP/pg_prove evidence, and produces local reports. Evidence parsing and
existing preflight safeguards must be preserved. Project creation via the
normal form uses fixture templates; import creates a project from supplied SQL.
There is no app-side database connection, execution agent, database login, or
connected AI provider. Supabase migrations and negative-control scripts are
test infrastructure, not an end-user execution service. See `README.md`,
`src/state/DemoStore.tsx`, `src/lib/sqlImport.ts`, `src/lib/pgtap.ts`,
`src/lib/evidence/engine.ts`, and `docs/VERIFIED_EVIDENCE.md`.

An import is source-derived, not live catalog truth. A generated pack is
unexecuted; a demo observation is simulated; imported output is a claim about
an external execution, not authenticated proof of origin. Hashes detect some
inconsistency but are not signatures or proof of a trustworthy environment.
Even genuine passing tests establish only the cases and environment tested.

## Release priorities

| Tier | Scope |
| --- | --- |
| First professional release | Blank/import-first workspace; explicit unsupported/unknowns; schema and policy inventory; expected-access scenarios; cross-user and cross-tenant cases where fixtures can be safely constructed; pgTAP export and consented local disposable execution via companion; evidence provenance and integrity; scoped reports; usable errors and CI-compatible artifacts. |
| Follow-up | Schema/policy diffs, regression history, coverage mapping, justified remediation, broader PostgreSQL constructs, first-class CI workflows. |
| Advanced, gated | AI explanations and test drafting with explicit provider/data consent and human review; richer Storage and JWT support after semantic and threat-model work. |
| Out of scope for initial release | Hosted database credential collection, autonomous SQL execution/remediation, security certification, billing, and claims of complete policy coverage. |

Deliver one thin, real import-to-test-to-report path before widening coverage.
Sandbox fixtures remain optional, visually unmistakable, and isolated from real
workspace evidence. No missing real input may silently select sample data.

## Measures and open questions

For release validation, a new user must complete the documented real-project
journey without a seeded project and see every unsupported construct and
evidence origin. Record time to first trustworthy result, completion rate,
failed setup reasons and accessibility defects in consented usability studies;
no adoption or performance targets are asserted without a baseline. Confirm
Windows packaging, parser coverage, CLI installation friction, and demand with
representative users before productizing the companion.
