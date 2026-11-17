# RLSpect Studio

A demo-first RLS regression workbench for Supabase projects. It records what a user
*should* be allowed to do, keeps observed results separate, classifies each check with
explicit evidence rules, and exports a readable report plus an **unexecuted** pgTAP pack.

RLSpect Studio is deliberately not a live security scanner. Nothing in this repository
connects to a database, authenticates a user, executes SQL, or calls a network API. Every
observation in the product is fictional demo data, and every surface says so.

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

## Requirements

- Node.js 20 or newer (CI uses 20; the project is developed on current Node 24)
- npm 10 or newer with lockfile v3 support
- A modern browser

## Install and run

```bash
npm ci
npm run dev        # Vite dev server
npm run build      # tsc --noEmit && vite build
npm run preview    # serve the production build
npm run typecheck  # tsc --noEmit
npm test           # Vitest (unit + route smoke)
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
| `/app/reports` | Report preview, print, HTML download, copy summary |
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
- Every result carries **provenance**: currently `demo-simulation` or `demo-fixture`, both
  simulated. `imported` and `observed` are reserved for future real pgTAP/database output
  and are never inferred from demo data.

## SQL import and pgTAP workflow

1. Open `/app/import` and select one or more `.sql` migration files. They are read locally.
2. Review the static inventory: tables, RLS enablement, policies, policy events, warnings.
3. Create suggested checks for a suite, or author your own at `/app/scenarios/new`.
4. Open `/app/test-pack` and generate the pgTAP pack for a project and suite.
5. Download the generated SQL and README. The SQL file is marked **UNEXECUTED** and contains
   no credentials.
6. To run it, use your own local Supabase stack (`supabase test db` with pgTAP installed).
   RLSpect Studio never executes the pack.
7. The repository also ships an opt-in end-to-end harness that executes a generated pack
   against a disposable local stack. See
   [docs/PGTAP_INTEGRATION_TESTING.md](docs/PGTAP_INTEGRATION_TESTING.md).

See [docs/SQL_IMPORT.md](docs/SQL_IMPORT.md) and [docs/PGTAP_EXPORT.md](docs/PGTAP_EXPORT.md)
for the parser and generator contracts.

## Security and privacy boundaries

- No database connection, SQL execution, authentication, JWT handling or billing provider in
  the application. Test-only harness scripts execute generated SQL against a disposable local
  Supabase stack; they are not part of the app runtime.
- No service-role key or other credential exists in the repository or the generated pack.
- No user-uploaded source code is executed; SQL files are parsed as text only.
- All demo state is client-side. When persistence is enabled it is stored under
  `rls-spect-studio:v1` in `localStorage`; disabling persistence removes that key.
- The only external runtime request is the Google Fonts stylesheet and font files referenced
  by `index.html`. Self-hosting them and adding a restrictive Content-Security-Policy are
  recommended before any production deployment.
- Reports are unsigned, editable HTML. They are not certifications and state their limits.

## Verification

Current gates (all run locally and in CI via `.github/workflows/ci.yml`):

```bash
npm ci
npm run typecheck
npm test
npm run build
```

The test suite covers classification honesty rules, agreement denominators, provenance,
identity-kind privilege handling, deterministic simulation, scenario creation, run
completion, persisted-state validation and migration, report generation and route smoke
rendering. It does not claim runtime security coverage of any database.

`.github/workflows/pgtap-e2e.yml` additionally generates the pgTAP pack, starts a disposable
local Supabase stack, verifies the database target is local, and runs `supabase test db`.

See [docs/BASELINE_AUDIT.md](docs/BASELINE_AUDIT.md) for the audit history and current
finding status.

## Known limitations

- Demo runs are deterministic simulations; they are not evidence about a real RLS setup.
- Static SQL parsing covers common DDL and policy statements only; unsupported statements are
  reported as warnings rather than interpreted.
- The pgTAP end-to-end harness proves one generated pack against one disposable local schema
  (`public.tasks`). It does not certify other schemas or hosted projects, and the workbench
  itself still never executes the pack.
- Completed run results are immutable snapshots. Review flags are live annotations on
  scenarios and do not rewrite historical runs.
- No ESLint configuration yet; typecheck and tests are the current static gates.
- The production bundle is a single chunk above Vite's 500 kB warning threshold.
- Accessibility has been implemented and smoke-checked in earlier phases but is not yet
  covered by automated tests.
