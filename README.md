# RLSpect Studio

**Find broken Supabase Row Level Security before your users do, without giving anyone access to your database.**

Apps built quickly with Supabase, often with AI coding tools, regularly ship with tables that
have no Row Level Security (RLS), policies that let any signed-in user edit everyone's rows, or
admin checks that trust data the user can change. RLSpect Studio reads your migration files,
lists every table and policy, flags common RLS mistakes in plain English, and generates a pgTAP
test pack you can run on a local Supabase stack to prove the policies behave as intended.

It runs entirely in the browser. It never connects to a database, never needs a key, and never
uploads your SQL.

| | |
| --- | --- |
| **Live demo** | <https://sid-cloud-hash.github.io/rls-spect-studio/> (fictional data; see [docs/LIVE_DEMO.md](docs/LIVE_DEMO.md)) |
| **Sample client report** | [Notely RLS review](docs/sample-report/notely-client-report.html), built from a [deliberately vulnerable fictional schema](examples/vulnerable-demo/) ([view rendered](https://sid-cloud-hash.github.io/rls-spect-studio/sample-report/notely-client-report.html)) |
| **Download** | [Latest release](https://github.com/sid-cloud-hash/rls-spect-studio/releases/latest) (static build as a zip) |
| **License** | [MIT](LICENSE) |

<p>
  <img src="docs/screenshots/findings.jpg" alt="RLSpect findings page for the Notely sample, listing each finding by severity with its file, line and fix" width="49%">
  <img src="docs/screenshots/client-report.jpg" alt="The downloadable client report for the Notely sample, with a severity summary and a fix-first list" width="49%">
</p>

## Try it in two minutes

1. Open the [live demo](https://sid-cloud-hash.github.io/rls-spect-studio/) and choose
   **Check your migrations**.
2. Choose **Try a vulnerable sample**, then **Save static inventory**.
3. The inventory page lists 9 findings (5 high, 1 medium, 3 low), each with where it is in the
   SQL and how to fix it.
4. Enter a client name and **Download client report** for a standalone HTML report you can print
   to PDF.
5. Open **Test pack** to generate pgTAP tests for the checks you author.

To review your own project, use **Browse files** on the Import migrations page with the `.sql` files from
`supabase/migrations`. They are read in your browser and never leave it.

## What the static review checks

| Code | Severity | Mistake |
| --- | --- | --- |
| RLS-001 | High (public schema) | A table never enables RLS, or a later migration disables it |
| RLS-002 | High (Medium if only WITH CHECK is open) | An UPDATE, DELETE or ALL policy that is `true`, or only checks `auth.uid() IS NOT NULL` |
| RLS-003 | High if the table has an owner column or is `storage.objects`, otherwise Medium | An INSERT policy that accepts any row |
| RLS-004 | High | A policy that decides access from `user_metadata`, which users can edit |
| RLS-005 | Low | Every row readable by anonymous visitors (fine for public data) |
| RLS-006 | Low | RLS enabled with no permissive policies, so the app silently reads nothing |
| RLS-007 | Low | A write policy with no `TO` clause, so it applies to `anon` too |
| RLS-008 | High if it reads a table with RLS on, otherwise Medium | A view in `public` without `security_invoker`, or a materialized view, which skips RLS |

Policies for `service_role` alone are ignored (that role bypasses RLS), and an open permissive
policy is not reported when a restrictive policy with an owner check narrows it.

A finding is a reason to review a policy, not proof that data was exposed. Policies changed in the
Supabase dashboard, grants and functions are not visible to a static read. That is why the next step is the pgTAP pack, which tests real behaviour on a local stack.

## Check every pull request

The same static review runs as a GitHub Action. It reads the `.sql` files in your migrations
folder, marks each finding on the file and line in the pull request, writes a summary table, and
fails the check when a finding is at or above `fail-on`. It never connects to a database.

```yaml
# .github/workflows/rlspect.yml
name: RLS check
on: [push, pull_request]
permissions:
  contents: read
jobs:
  rlspect:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: sid-cloud-hash/rls-spect-studio@main # pin to a release tag or commit SHA
        with:
          migrations: supabase/migrations # default
          fail-on: high # high, medium, low or none
```

Outputs: `high`, `medium`, `low` and `total` counts. The import limits apply (20 files, 512 KB each,
2 MB in all); with more files, point `migrations` at a folder that holds the ones to check. To run
it locally: `node action/dist/index.mjs supabase/migrations`.

## How it works

```mermaid
flowchart LR
  A[Migration .sql files] -->|parsed as text in the browser| B[Policy inventory]
  B --> C[Static findings<br/>RLS-001 to RLS-008]
  C --> D[Client report<br/>HTML / PDF]
  B --> E[Expected-access checks]
  E --> F[pgTAP test pack]
  F -->|you run it on a local Supabase| G[TAP output]
  G -->|imported back| H[Verified report]
```

The rest of this README is the detailed reference: capabilities, routes, the evidence rules and
the verification gates.

## What it does today

| Capability | What is real | What is not |
| --- | --- | --- |
| Static findings and client report | Rules RLS-001 to RLS-008 run on the parsed inventory; the client report is a standalone HTML file built in the browser | Findings are review prompts, not proof of exposure; dashboard-made policies are invisible |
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
npm run report:sample      # regenerate docs/sample-report from examples/vulnerable-demo
```

No terminal? The [live demo](https://sid-cloud-hash.github.io/rls-spect-studio/) is the same app,
and every release has the built app as a zip that any static file server can host.

`npm ci` is the supported install path; the lockfile is committed and CI verifies it.

### Standalone Windows x64 candidate

When you have a candidate, extract it and double-click **RLSpect-Studio-x64.exe**.
It opens your browser at `http://127.0.0.1:41731`. If the browser does not open,
use that exact address. Keep the launcher window open while using RLSpect and
close it to stop. No Node.js, Go, Supabase, cloud account, or internet connection
is required to run the built candidate. Respect Windows trust warnings; this
candidate is unsigned. If the port is busy, the launcher stops rather than
opening some other program's page. Use the same browser profile and exact
address to reopen saved demo data. Data from the hosted demo, Vite preview,
or another browser profile is not copied into this edition.

To build the candidate, install Go (1.24 or later) alongside the usual repo
build tools, run `npm ci`, `npm run build` with the default Vite base, then run
`node scripts/package-standalone.mjs`. The script tests the local HTTP handler and
produces `dist-standalone/RLSpect-Studio-x64.exe` without publishing it. Include
the project and bundled dependency license notices with a distributed ZIP.
The Windows CI job builds a fresh executable, launches its loopback server,
checks that it serves the bundled app and a deep link, then records the tested
executable's SHA-256. This does not verify a different binary with a different
checksum, the double-click browser handoff, or a clean-machine browser journey.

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
| `/app/inventory/:projectId` | Parsed policy inventory, static findings and client report download |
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
