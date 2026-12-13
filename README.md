# RLSpect Studio

A demo-first RLS regression workbench for Supabase projects. It records what a user
*should* be allowed to do, keeps observed results separate, classifies each check with
explicit evidence rules, and exports a readable report plus an **unexecuted** pgTAP pack.
Real pgTAP / pg_prove output can be imported as execution evidence and reported separately
from the fictional demo.

RLSpect Studio is deliberately not a live security scanner. The application never connects
to a database, authenticates a user, executes SQL, or calls a network API. The only code in
this repository that executes SQL is the opt-in pgTAP test harness and its CI workflow, which
run a generated pack against a disposable local Supabase stack. Every simulated observation in the product is fictional demo data, and every surface says so.
Imported execution artifacts are parsed in the browser and are never executed or uploaded.

## What it does today

| Capability | What is real | What is not |
| --- | --- | --- |
| Expected-access authoring | Projects, suites, tables and checks are stored locally | No database or auth schema is read |
| Static SQL import | Migration files are tokenised and parsed in the browser | No SQL is executed; no database is contacted |
| Policy inventory | Tables, RLS state, policies, policies events and warnings are derived statically | The inventory can be incomplete for unsupported statements |
| Demo runs | Deterministic, seeded simulation with explicit provenance on every result | Results are not observations of any real system |
| Outcome classification | Expected vs observed compared with strict evidence rules | A pass is not a security certification |
| Reports | Local HTML export, print-to-PDF and clipboard summary | No upload, no signing, no server rendering |
| pgTAP export | Generates a test pack and README from authored checks | The pack is never run by this app |
| Execution evidence | Imports TAP / pg_prove / RLSpect JSON output, matches assertions to authored scenario ids, binds the run to the generated pack hash, records a recomputed artifact hash and self-declared environment, classifies runs pessimistically with typed integrity issues | A parsed pass needs a self-declared local target, matching pack hash and — for JSON — a complete recorded pack identity; it still does not prove who ran the tests or that the database is secure |
| Verified reporting | Separate report and JSON evidence export built only from imported artifacts, worded as "Parsed assertions passed" | Not a database-wide certification; demo and verified reports never mix |

## Requirements

- Node.js 22 or newer (CI uses 22; the version is pinned in `.nvmrc`)
- npm 10 or newer with lockfile v3 support
- A modern browser

## Install and run

```bash
npm ci
npm run dev        # Vite dev server
npm run build      # tsc --noEmit && vite build
npm run preview    # serve the production build
npm run typecheck  # tsc --noEmit
npm run lint       # ESLint
npm test           # Vitest (unit, interaction and route smoke)
npm run test:coverage      # Vitest with coverage report
npm run test:e2e           # Playwright end-to-end tests (Chromium)
npm run test:e2e:generate  # regenerate the committed pgTAP pack in supabase/tests
```

`npm ci` is the supported install path; the lockfile is committed and CI verifies it.

### Windows rollup workaround

On hosts where Windows Application Control blocks Rollup's native binary, this project
resolves `rollup` to `@rollup/wasm-node` through a matching dev-dependency alias and
`overrides` entry in `package.json`. The alias and override specs must stay identical or npm
refuses to install (`EOVERRIDE`). Do not remove the workaround without confirming that the
native binary is permitted on the target host.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Product overview and interactive local demo |
| `/app` | Project overview, agreement signal, attention queue, recent runs |
| `/app/projects` | Project list and creation |
| `/app/projects/:projectId` | Tables, suites, scenarios and runs for one project |
| `/app/import` | Static SQL migration import |
| `/app/inventory/:projectId` | Parsed policy inventory |
| `/app/suites/:suiteId` | Suite overview, scenarios and access matrix |
| `/app/matrix` | Filterable access matrix with evidence detail |
| `/app/scenarios/new` | Expected-access authoring |
| `/app/runs` | Run history and demo-run launcher |
| `/app/runs/:runId` | Run result ledger with provenance per row |
| `/app/test-pack` | Unexecuted pgTAP pack preview and download |
| `/app/evidence` | Import execution output, local history |
| `/app/evidence/:evidenceId` | Integrity, environment, scenario evidence, assertions and deterministic observations |
| `/app/reports` | Report preview, print, HTML download, copy summary |
| `/app/reports?type=verified` | Verified execution report built from one imported artifact |
| `/app/docs` | Classification rules, privacy, limits and FAQ |
| `/app/settings` | Theme, motion, density, persistence and reset |

## How outcomes are decided

- **Agreement** is `pass ÷ (pass + mismatch)` across *decided* checks. Review items are
  unconfirmed and excluded from the denominator, as are not-tested and privileged checks.
  A zero denominator is shown as `—`, never `0%`.
- **Unknown** observations and **missing/partial evidence** can never become a pass.
- A **mismatch** is a question for investigation, not proof of a vulnerability.
- The Supabase **service role** bypasses RLS. It is displayed as privileged context and is
  never scored as a user outcome.
- Every demo run result carries **provenance** `demo-simulation` or `demo-fixture`, both
  simulated. Imported pgTAP / pg_prove / JSON output is kept as separate execution-evidence
  records (with a recomputed artifact hash) and is never merged into demo runs. The
  `imported` source marks scenarios authored for real execution, such as the pgTAP harness
  scenarios; `observed` (live database observation) is not produced. Neither is ever
  inferred from demo data.

## SQL import and pgTAP workflow

1. Open `/app/import` and select one or more `.sql` migration files. They are read locally.
2. Review the static inventory: tables, RLS enablement, policies, policy events, warnings.
3. Create suggested checks for a suite, or author your own at `/app/scenarios/new`.
4. Open `/app/test-pack` and generate the pgTAP pack for a project and suite.
5. Download the generated SQL and README. The SQL file is marked **UNEXECUTED** and contains
   no credentials.
6. To run it, use your own local Supabase stack (`supabase test db` with pgTAP installed).
   RLSpect Studio never executes the pack.
7. Import the output at `/app/evidence` to record it as imported execution evidence. Copy the
   two metadata lines shown there (`# target: local disposable Supabase stack` and the
   current pack SHA-256), prepend them to your TAP output, and import the file. The parser
   matches assertions by `Scenario <id>:` tags, recomputes the artifact hash from the
   imported bytes and only marks a run `passed` when the plan is a positive integer exactly
   equal to the number of assertions numbered 1..plan in order, every assertion matched, the
   target is self-declared local, the generated pack belongs to the selected project and
   suite, and the declared pack hash equals the generated pack. A `Result: FAIL`,
   a failed or dubious subtest, contradictory plans/summaries or numbering, a hosted hint, or
   a JSON environment that contradicts the embedded raw TAP keeps the record `incomplete`.
   Re-importing an evidence JSON re-parses its raw TAP and re-checks its recorded pack hash
   and identity against the current selection; legacy JSON without a complete recorded pack
   identity never passes. Stored passes are re-derived from their raw TAP and the current
   authored scenario inventory when state loads: the same plan-count rule is applied, the
   recorded `projectId` must match the recorded suite, only scenarios owned by that suite and
   project are used, and scenario ids, match classifications, assertion results and record
   counts must agree exactly, or the record is downgraded to `incomplete`. Totals are
   recomputed from the raw TAP rather than trusted from storage.
   Do not insert a hash into the file itself.
8. Build a verified execution report or JSON evidence export at
   `/app/reports?type=verified`.
9. The repository also ships an opt-in end-to-end harness that executes a generated pack
   against a disposable local stack. See
   [docs/PGTAP_INTEGRATION_TESTING.md](docs/PGTAP_INTEGRATION_TESTING.md).

See [docs/SQL_IMPORT.md](docs/SQL_IMPORT.md), [docs/PGTAP_EXPORT.md](docs/PGTAP_EXPORT.md)
and [docs/VERIFIED_EVIDENCE.md](docs/VERIFIED_EVIDENCE.md) for the parser, generator and
evidence contracts.

## Security and privacy boundaries

- No database connection, SQL execution, authentication, JWT handling or billing provider in
  the application. Test-only harness scripts execute generated SQL against a disposable local
  Supabase stack; they are not part of the app runtime.
- No service-role key or other credential exists in the repository or the generated pack.
- No user-uploaded source code is executed; SQL files are parsed as text only.
- All demo state is client-side. When persistence is enabled it is stored under
  `rls-spect-studio:v1` in `localStorage`; disabling persistence removes that key. Local
  storage is editable, so it is not tamper-proof; evidence records are revalidated against
  their raw TAP and the authored scenario inventory on load.
- Fonts are self-hosted and the production build applies a Content-Security-Policy. The app
  makes no external runtime requests.
- Reports are unsigned, editable HTML. They are not certifications and state their limits.
- Imported execution evidence is parsed in the browser, stored locally, and never uploaded.
  SHA-256 is recomputed from the imported bytes; a hash inside a file is never trusted as
  authentication. The execution target and environment are self-declared and not
  independently verified. Hashes do not prove who ran the tests, where they ran, or that
  the environment was honest.

## Verification

Current gates (all run locally and in CI via `.github/workflows/ci.yml`):

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run test:audit-summary
npm run build
npm run test:e2e
npm audit --json
npm audit --omit=dev --json
```

The test suite covers classification honesty rules, agreement denominators, provenance,
identity-kind privilege handling, deterministic simulation, scenario creation, run
completion, persisted-state validation and migration, report generation, TAP parsing
including typed integrity issues (failed subtests, contradictory summaries and plans,
numbering including entirely unnumbered output, conflicting target/hash headers, hosted
hints), the shared plan-completeness rule (positive plan, exact assertion count, ordered
1..plan numbering), evidence classification and matching (including unstated, local and
hosted targets, missing, matching and mismatched pack hashes, missing project or suite,
artifact hash recomputation and JSON round-trips), raw-TAP-authoritative JSON imports,
load-time revalidation of stored passes against the plan rule, recorded project/suite
identity and the authored scenario inventory, generator preflight including effective role,
ownership, trigger and rewrite-rule checks, combined `ALTER TABLE` parsing, deterministic
insights, verified-report escaping and route smoke rendering. It does not claim runtime
security coverage of any database.

The CI `audit` job runs the summarizer's validation tests (`npm run test:audit-summary`,
Node's built-in test runner), then both audit commands. Each report is validated fail-closed
against its recorded exit status: `auditReportVersion: 2`, expected npm audit structure,
non-negative integer severity counts consistent with the total and the detail entries,
well-formed vulnerability details (package name matching its object key, boolean `isDirect`,
valid `via` dependency names or advisory objects, and supported `range`/`nodes`/`effects`/
`fixAvailable` shapes), per-detail severities matching every metadata severity bucket, no
npm error object, and exit 0 only with zero findings / exit 1 only with findings. A
malformed, missing or contradictory report fails the job instead of being shown as a clean
scan. Valid findings are report-only and never change the verify job's typecheck, test or
build results. Exit statuses, the human-readable summary and both JSON reports are written
into the run summary and uploaded as the `dependency-audit` artifact even when validation
fails. See [docs/DEPENDENCY_AUDIT.md](docs/DEPENDENCY_AUDIT.md) for the dated findings and
production impact assessment.

`.github/workflows/pgtap-e2e.yml` additionally generates the pgTAP pack, starts a disposable
local Supabase stack, verifies the exact project container and published DB port, runs
`supabase test db`, then runs negative controls that disable RLS, revoke INSERT, grant
`BYPASSRLS` to `authenticated`, transfer effective ownership, add a BEFORE DELETE trigger and
add a rewrite rule. Each control must exit non-zero with its intended preflight diagnostic
before `supabase db reset` restores a passing run.

[docs/BASELINE_AUDIT.md](docs/BASELINE_AUDIT.md) is a historical pre-1.0 audit record. See
[CHANGELOG.md](CHANGELOG.md) for release changes.

## Known limitations

- Demo runs are deterministic simulations; they are not evidence about a real RLS setup.
- Imported evidence describes one artifact and one pack. A complete pass covers only the
  generated assertions; it never certifies the database, other tables or untested policies.
- The execution target is a declaration inside the artifact. The studio cannot prove the
  tests ran on a local disposable stack, on the declared machine, or against the declared
  schema; environment values are self-reported.
- TAP parsing supports the subset documented in [docs/VERIFIED_EVIDENCE.md](docs/VERIFIED_EVIDENCE.md);
  unrecognised lines are reported, never interpreted.
- Deterministic observations are advisory suggestions, not verified fixes. No AI provider
  is wired in yet; the interface exists for one.
- Static SQL parsing covers common DDL and policy statements only; unsupported statements are
  reported as warnings rather than interpreted.
- The pgTAP end-to-end harness proves one generated pack against one disposable local schema
  (`public.tasks`). It does not certify other schemas or hosted projects, and the workbench
  itself still never executes the pack.
- The runtime preflight checks the conditions it can read from the catalogs — RLS enabled,
  `authenticated` not superuser/BYPASSRLS, no effective ownership without forced RLS, no
  enabled user-defined trigger or non-`_RETURN` rewrite rule, and required INSERT privileges.
  It does not certify a policy's correctness, and it conservatively rejects trigger- or
  rule-based schemas even when they might be safe.
- The local harness is destructive: it runs `supabase db reset`, which drops and recreates the
  local database. It requires `RLSPECT_ALLOW_DISPOSABLE_RESET=1`, resolves the exact project
  container and DB port from `supabase/config.toml`, and refuses ambiguous or hosted targets.
- `localStorage` evidence is revalidated against raw TAP and the current scenario inventory,
  but it is still editable local storage, not authenticated storage.
- Dependency audit: two moderate advisories remain in the production React Router
  dependency and dev-only critical/high advisories remain in Vite/Vitest. Every available
  fix is a breaking major upgrade and was not applied; see
  [docs/DEPENDENCY_AUDIT.md](docs/DEPENDENCY_AUDIT.md). The application is not certified
  free of vulnerabilities.
- Completed run results are immutable snapshots. Review flags are live annotations on
  scenarios and do not rewrite historical runs.
- Automated accessibility checks cover the tested routes only; they do not replace a manual
  accessibility review.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, gates and pull request expectations, and
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Demo results and
reports are not security claims.

## License

[MIT](LICENSE) © RLSpect Studio contributors
