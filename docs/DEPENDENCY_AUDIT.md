# Dependency security audit

Dated summary of the dependency audit run on **2026-11-17** for the lockfile committed
on branch `fix/persisted-pass-plan-and-audit-report`. It records findings only; the CI
job that produces the full machine-readable reports is described at the end.

## Commands and results

| Command | Exit | Findings |
| --- | --- | --- |
| `npm audit --json` | 1 | 8 total: 2 critical, 1 high, 5 moderate, 0 low |
| `npm audit --omit=dev --json` | 1 | 2 total: 2 moderate, 0 high, 0 critical |

`npm audit` exits 1 whenever findings exist. `npm audit fix` (without `--force`) offers
no remediation: every available fix crosses a major version. No dependency was changed
in this pass, so the lockfile is unchanged.

## Findings

| Package | Installed | Relationship | Severity | Advisories | Affected range | Fix available |
| --- | --- | --- | --- | --- | --- | --- |
| `react-router` | 6.30.6 | transitive via `react-router-dom` (production) | moderate | GHSA-wrjc-x8rr-h8h6 (open redirect via backslash in `<Link>`/`useNavigate`), GHSA-337j-9hxr-rhxg (constructor injection in `deserializeErrors()` SSR hydration) | `6.0.0 - 7.17.0` | `react-router-dom@7.18.5` (breaking major) |
| `react-router-dom` | 6.30.6 | direct dependency (production) | moderate | via `react-router` | `6.0.0-alpha.0 - 7.17.0` | `react-router-dom@7.18.5` (breaking major) |
| `vite` | 5.4.21 | direct devDependency | high | GHSA-4w7w-66w2-5vf9, GHSA-v6wh-96g9-6wx3, GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm, GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22, GHSA-fx2h-pf6j-xcff | `<=6.4.3` | `vite@8.3.8` (breaking major) |
| `vitest` | 2.1.9 | direct devDependency | critical | GHSA-5xrq-8626-4rwp, GHSA-82fw-gwwq-j7x9, plus `tinypool`/`vite` | `<=4.1.10` | `vitest@5.1.0` (breaking major) |
| `tinypool` | 1.1.1 | transitive via `vitest` | critical | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr (prototype pollution to RCE) | `<=2.1.1` | `vitest@5.1.0` (breaking major) |
| `@vitest/mocker` | 2.1.9 | transitive via `vitest` | moderate | GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8 | `<=4.1.11` | `vitest@5.1.0` (breaking major) |
| `vite-node` | 2.1.9 | direct devDependency | moderate | via `vite` | `<=2.2.0-beta.2` | `vite-node@6.0.0` (breaking major) |
| `esbuild` | 0.21.5 | transitive via `vite` | moderate | GHSA-67mh-4wv8-2f99 | `<=0.24.2` | `vite@8.3.8` (breaking major) |

Dependency paths: `react-router-dom@6.30.6 → react-router@6.30.6`;
`vite@5.4.21 → esbuild@0.21.5`; `vitest@2.1.9 → @vitest/mocker@2.1.9, tinypool@1.1.1,
vite-node@2.1.9 (deduped), vite@5.4.21`; `@vitejs/plugin-react@4.7.0 → vite` (deduped).

## Production versus development impact

Only `react-router` and `react-router-dom` (both moderate) ship in the production bundle;
the production-only audit reports no critical or high findings.

- **React Router open redirect** requires an application-supplied navigation target that
  an attacker controls. Every `Link`/`useNavigate` target in this codebase is an internal
  path built from locally generated ids (`project.id`, `suite.id`, `run.id`,
  `evidence.id`); query parameters are only read for filtering and never forwarded to
  navigation. No reachable redirect sink was found.
- **React Router SSR hydration injection** requires server-side rendering with
  `deserializeErrors()`. This application is a client-only Vite SPA with no SSR entry
  point, so this code path is not reachable.
- **Vite, vitest, vite-node, @vitest/mocker, tinypool and esbuild** are development and
  test tooling. They are not part of the shipped bundle. Their advisories concern the dev
  server, the test UI/worker options, or build-time processing of trusted repository
  code; they apply to whoever runs the local toolchain, not to end users of the built app.

## Risk assessment

The two critical and one high findings are development-only and remediable only by
breaking major upgrades (`vitest@5`, `vite@8`); they were intentionally not applied in
this verification pass, per the phase brief. The two production findings are moderate,
require a reachable attacker-controlled navigation target or an SSR entry point that this
client-only application does not have, and have no non-breaking fix available
(`react-router-dom` 7.18.5 is a major upgrade). The application is therefore **not
certified free of vulnerabilities**; material unresolved production advisories remain and
must be resolved by a planned React Router 7 migration before any release claim is made.

## Repeatable audit in CI

The `audit` job in `.github/workflows/ci.yml` runs both audit commands, records their exit
statuses in `audit-output/exits.txt`, writes a human-readable summary, appends it to the
workflow run summary and uploads `audit-output/` (both JSON reports plus the summary) as
the `dependency-audit` artifact. The job fails only when an audit command fails in a way
other than exit 1 (findings) or when no JSON report is produced; findings are reported,
labelled report-only, and never alter the verify job's typecheck, test, build or pgTAP
results. GitHub retains artifacts for a limited period, so the artifact is the
machine-readable record and this file is the dated human summary.
