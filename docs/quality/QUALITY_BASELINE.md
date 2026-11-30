# Forensic quality baseline

- **Observed:** 2026-11-30 (UTC)
- **Repository revision:** `a9897fbcfc126ffd1e8baf85b24ef398ce4b3849`
- **Branch:** `product/phase-0-discovery`
**Scope:** implementation, tests, CI, dependencies, security-sensitive boundaries, and available historical/live quality evidence.

This is a point-in-time, read-only investigation. The worktree was clean before this document was created. No application, dependency, lockfile, migration, workflow, or test code was changed. A local production build wrote its normal ignored build output.

## Repository inventory

The repository is a 105-file React 18 / TypeScript / Vite SPA. Its own description and architecture are explicit that it is a local-first demo, not a live database scanner.

| Area | Evidence and current behavior |
| --- | --- |
| UI and navigation | `src/App.tsx`, `src/main.tsx`, `src/pages/`, and `src/components/` implement the client-side product and workspace routes. `src/main.tsx` mounts React directly; no server-rendering entry point is present. |
| State and simulation | `src/state/DemoStore.tsx`, `src/data/fixtures.ts`, `src/lib/demoState.ts`, and `src/lib/engine.ts` manage browser state, sample data, and deterministic simulated runs. Persistence is under `rls-spect-studio:v1` in `localStorage`; persisted content is editable by the local user. |
| Static SQL import | `src/lib/sql/tokenize.ts` and `src/lib/sqlImport.ts` tokenize and parse selected migration text in the browser. The parser declares limits of 20 files, 512 KiB per file, 2 MiB total, 2,000 statements, and 2,000 expression characters. Unsupported input is not a complete schema inventory. No SQL is executed by the app. |
| Test-pack generation | `src/lib/pgtap.ts` produces a downloadable pgTAP pack from supported, authored scenarios. The generated pack is labelled unexecuted; app code does not connect to a database. |
| Imported execution evidence | `src/lib/evidence/tap.ts` and `src/lib/evidence/engine.ts` parse TAP/pg_prove/RLSpect JSON as data, enforce input limits, match explicit scenario IDs, and recompute derived pass fields from raw TAP and current scenario inventory. A “pass” still depends on self-declared environment metadata and is not authenticated evidence. |
| Reports and exports | `src/lib/report.ts` and `src/lib/verifiedReport.ts` produce client-side output. The demo report escapes interpolated values and states that it is simulated; verified reports describe parsed assertions, not a security certification. |
| Test-only database harness | `scripts/`, `supabase/migrations/`, and `supabase/tests/` provide a separate local Supabase/pgTAP harness for the sample `public.tasks` and `public.events` schema. The negative-control script intentionally mutates and resets the disposable database. |
| Runtime network surface | `index.html` requests Google Fonts CSS and font files. The app has no configured API client, database connection, authentication/JWT handling, or server in the repository. No deployment configuration was found. |

### Tests and verification entry points

- `npm test` runs Vitest. Test files cover classification, demo-state validation, E2E harness generation, evidence parsing/matching, pgTAP generation, reports, SQL import, and route smoke rendering; see `src/**/*.test.ts(x)`.
- `scripts/dependency-audit-summary.test.mjs` tests validation of npm audit JSON, including malformed and internally contradictory reports.
- `npm run typecheck` and `npm run build` run TypeScript checks; the build also produces the Vite bundle.
- `npm run test:e2e:generate` regenerates the committed pgTAP pack.
- `.github/workflows/ci.yml` runs Node 20 `npm ci`, typecheck, unit tests, build, and a dependency-audit report job. There is no lint script/configuration in `package.json`.
- `.github/workflows/pgtap-e2e.yml` separately generates the pack, checks for stale output, starts disposable local Supabase, executes pgTAP, and runs destructive negative controls behind `RLSPECT_ALLOW_DISPOSABLE_RESET=1`. It has a 30-minute timeout and `contents: read` permissions. `scripts/local-target.sh` checks the unlinked local target, configured URL/port, and exact project container before the destructive workflow.

## Live checks performed

Commands were run on the current checkout with Node `v26.13.0`, npm `11.20.0`; CI is configured for Node 20. The lockfile resolves React `18.3.1`, React Router / `react-router-dom` `6.30.6`, Vite `5.4.21`, Vitest `2.1.9`, `vite-node` `2.1.9`, TypeScript `5.9.3`, and the Rollup WASM alias `4.68.4`.

| Check | Result |
| --- | --- |
| `npm test` | Pass: 195 tests, 0 failures, 0 pending. |
| `npm run typecheck` | Pass. |
| `npm run build` | Pass; Vite reports a 609.23 kB minified JavaScript chunk (169.08 kB gzip), above its 500 kB warning threshold. |
| `npm run test:audit-summary` | Pass: 25 tests. |
| `npm audit --json` | Exit 1; valid report, 8 findings: 2 critical, 1 high, 5 moderate. |
| `npm audit --omit=dev --json` | Exit 1; valid report, 2 moderate findings, no high/critical. |

The live audit was queried against the npm registry on the observation date. It reports advisories for the installed dependency graph; this is not, by itself, proof that an application-level exploit is reachable. The full report lists `react-router`, `react-router-dom`, `vite`, `vitest`, `tinypool`, `@vitest/mocker`, `vite-node`, and `esbuild`. npm's currently offered fixes are major upgrades (including React Router 7, Vite 8, and Vitest 5); they require compatibility work rather than an unreviewed force-upgrade.

The browser app's stated and implemented boundaries materially limit what these results mean: the React Router findings are registry advisories, not demonstrated application vulnerabilities; app navigation is client-side and this repository has no SSR entry point. Development-tool advisories matter to people running the toolchain and CI, but do not establish that the tool is remotely exploitable. No vulnerability was reproduced or confirmed in application code during this investigation.

## Security-sensitive boundaries and limits

1. **Untrusted import is parsed, not executed.** SQL and evidence imports are text inputs, subject to limits and parsers. The pgTAP generator emits SQL for a user to run separately. Treat parser coverage as partial, not as evidence that imported SQL has been safely evaluated.
2. **Evidence integrity is not authenticity.** The app re-parses raw TAP and revalidates stored derived results (`src/lib/evidence/engine.ts`), but browser storage can be edited. The target/environment is self-declared, and a SHA-256 digest binds bytes but does not prove who ran them or where.
3. **Simulation is not observation.** Demo run outcomes are deterministic fixtures (`src/lib/engine.ts`, `src/data/fixtures.ts`). A mismatch or parsed test result is not a database-wide security verdict.
4. **Database execution is confined to the separate harness.** `scripts/run-pgtap-negative-controls.sh` calls `supabase db reset`, which destroys/recreates the configured local database. Its opt-in gate and exact-target checks are important safety controls. This investigation did not run that script.
5. **Deployment controls are unknown.** `index.html` loads fonts from Google and there is no checked-in deployment/server configuration or Content Security Policy. The runtime and headers of any hosted deployment cannot be inferred from this checkout.

## Historical versus current evidence

- The user-supplied 2026-11-29 Qlty screenshots show maintainability C,
  108 smells, security F with 6 high issues in the overview, 19.5% debt
  ratio, four months estimated remediation, 1.8% duplication, no coverage and
  26 issue rows. The separate project list shows 25 security findings. These
  numbers use different views/counting and must not be added or described as
  a live scan. The screenshots list six unpinned action references, two
  credential-persistence occurrences, dependency alerts and complexity
  hotspots (`sqlImport.ts`, `tokenize.ts`, `pgtap.ts`, `Evidence.tsx`,
  `engine.ts`). Live Qlty could not be retrieved: `curl` to `qlty.sh` failed
  DNS resolution on 2026-11-30. Current grades and issue counts are unknown.
- Current source independently confirms tag-pinned `uses:` entries in both
  workflow files, including checkout, setup-node, upload-artifact and setup-cli;
  checkout does not explicitly set `persist-credentials: false`. These are
  hardening opportunities, not evidence that credentials leaked.
- `docs/BASELINE_AUDIT.md` is an earlier audit dated **2026-11-16** of commit `a5f25ff`; its route/test counts, clean-install statement, and issues are historical, not a description of this revision.
- `docs/DEPENDENCY_AUDIT.md` records an **2026-11-17** audit against `c1e51ce`. Its 8 full / 2 production findings remain numerically consistent with this live run, but its installed/fix-version details are a dated snapshot (for example it records a different proposed React Router fix). Use the live result above for this baseline and the old report for audit history.
- `docs/PGTAP_INTEGRATION_TESTING.md` records manual integration evidence dated **2026-11-17**. It is not a run of the harness during this investigation.
- A read-only `gh run list --limit 12` query showed successful CI and pgTAP E2E runs on **2026-11-27** at `f0aa823a284c6d565f054a414d54b677cb2cd593`. The current revision is `a9897fb`; no run for that exact SHA appeared in the queried recent results. The lockfile and package manifest are unchanged between those revisions, but the latest remote green result should not be represented as a run of current HEAD. CI's audit job is report-only for findings: a successful workflow means the report was validated, not necessarily that npm audit found zero advisories.

## Explicit unknowns

- Whether this branch/revision is deployed, which hosting headers/CSP apply, or whether any actual users upload sensitive SQL or evidence.
- Whether any advisory condition is reachable in a particular user's local development setup; no external attacker-controlled navigation, SSR, or dev-server scenario was reproduced.
- Whether accessibility, keyboard, screen-reader, mobile, and browser behavior meet a formal standard; there is no automated accessibility or DOM-interaction gate.
- Whether the current HEAD's CI and pgTAP workflows pass remotely; the latest observed remote success is for a prior SHA.
- Whether generated pgTAP tests prove policy intent outside the narrow sample schema and supported scenarios; they do not cover a hosted database.
- npm advisory contents and recommended versions can change; the live audit is a dated observation, not a permanent guarantee.
