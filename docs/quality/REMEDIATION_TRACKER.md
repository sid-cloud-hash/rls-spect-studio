# Quality remediation tracker

- **Baseline:** [`QUALITY_BASELINE.md`](QUALITY_BASELINE.md), observed 2026-11-30 on `a9897fbcfc126ffd1e8baf85b24ef398ce4b3849`.
- **Status:** Recommendations only; no application or dependency changes were made. Owner and due date are unassigned.

Priority guide: **P1** resolve before a release or before depending on an affected toolchain; **P2** plan as a quality/release-hardening item; **P3** monitor or improve when relevant. Priorities reflect present evidence and intended local-first scope, not a claim that an exploit has been demonstrated.

## Work items

### Q-00 — Harden workflow dependencies and checkout credentials

- **Priority / status:** P1 before release; open.
- **Evidence and existing behavior:** `.github/workflows/ci.yml` and
  `.github/workflows/pgtap-e2e.yml` use mutable action tags; checkout uses the
  default credential-persistence behavior. Historical Qlty screenshots reported
  six unpinned uses and two persistence occurrences, but live Qlty is unavailable.
- **Why it matters:** A changed tag may run different code with CI permissions;
  persisted checkout credentials can increase exposure if later steps are
  compromised. This does not establish an actual credential leak.
- **Solution:** Verify action release provenance, pin full immutable commit
  SHAs, set `persist-credentials: false` where no authenticated push is needed,
  keep minimal permissions and inspect both uploaded artifact paths for secrets.
- **Verification:** Review pinned SHAs against upstream releases and run both CI
  workflows; run the existing scanner and confirm no artifact contains tokens.

### Q-01 — Coordinate production React Router remediation

- **Priority / status:** P1 before a production release claim; open.
- **Evidence and existing behavior:** `package.json`, `package-lock.json`; live `npm audit --omit=dev --json` on 2026-11-30 reports two moderate findings in `react-router` / `react-router-dom` `6.30.6` (GHSA-wrjc-x8rr-h8h6 and GHSA-337j-9hxr-rhxg). The registry-reported fix is a major React Router 7 upgrade. `src/App.tsx` is a client-side app; no SSR entry point is present.
- **Why it matters:** These packages are production dependencies. Audit findings are not confirmed reachable application vulnerabilities; they remain unresolved dependency advisories and future navigation/SSR changes may alter exposure.
- **Solution:** Plan a coordinated, reviewed React Router 7 migration. Review every `Link`, `useNavigate`, and route parameter; do not apply `npm audit fix --force` or infer safety from a package version alone.
- **Verification:** Run `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, and `npm audit --omit=dev --json`; review route behavior and any newly introduced server-rendering or external redirect behavior. Record the exact lockfile, audit date, and remaining advisories.
- **Unknowns:** Whether a future consumer wraps or extends this SPA with SSR or attacker-controlled navigation, and which React Router 7 release is compatible with the project's Node/React/tooling constraints at implementation time.

### Q-02 — Upgrade vulnerable development/test toolchain as a compatibility set

- **Priority / status:** P1 for contributors/CI that run the toolchain; open.
- **Evidence and existing behavior:** `package.json`, `package-lock.json`, `.github/workflows/ci.yml`, and `scripts/generate-pgtap-e2e.mts`. The 2026-11-30 full audit reports 2 critical, 1 high, and 5 moderate findings across development/test dependencies; npm offers major-version fixes (current audit output proposes Vitest 5.1.2, Vite 8.4.0, and `vite-node` 6.0.0). CI is Node 20. The `rollup` alias/override to `@rollup/wasm-node` is intentional and its specs must agree.
- **Why it matters:** These packages execute during local development, testing, and builds. They are not production dependencies, but their advisories affect toolchain risk; a major upgrade can break scripts, plugins, worker settings, Node support, or the Windows Rollup workaround.
- **Solution:** Evaluate Node engine and peer requirements, then upgrade Vite, Vitest, `vite-node`, the React Vite plugin, and Rollup alias/override together as needed. Avoid `--force`; retain an explicit compatibility record.
- **Verification:** On Node 20 and the supported developer runtime, run `npm ci`, `npm ls --depth=0`, typecheck, all tests, build, both audit commands, and the pgTAP E2E workflow. Confirm no unintended remote/hosted database target is introduced.
- **Unknowns:** Target release compatibility, whether the `vite-node` generator entry point remains appropriate, and how much CI/developer upgrade effort is required.

### Q-03 — Confirm checks on the exact revision before landing

- **Priority / status:** P1 as a merge/release check; pending.
- **Evidence and existing behavior:** `.github/workflows/ci.yml` and `.github/workflows/pgtap-e2e.yml` define the gates. The latest observed successful CI and pgTAP E2E runs were on `f0aa823` (2026-11-27), not current HEAD `a9897fb`.
- **Why it matters:** A prior green run is not evidence that the current SHA passed. Also, the CI audit job intentionally validates and reports npm findings; “workflow success” is not equivalent to “audit clean.”
- **Solution:** Require/review CI and pgTAP E2E results for the exact pull-request SHA before merging. Read the audit job summary/artifacts independently of the workflow conclusion.
- **Verification:** Confirm the run's `headSha` matches the candidate SHA and both workflows completed; confirm expected report-only audit outcome separately.
- **Unknowns:** The current branch's remote PR/run identity and eventual CI result were not established by the read-only recent-run query.

### Q-04 — Establish deployment font/CSP policy

- **Priority / status:** P2 before deployment; open.
- **Evidence and existing behavior:** `index.html` loads styles and fonts from `fonts.googleapis.com` and `fonts.gstatic.com`. `README.md` recommends self-hosting and a restrictive Content-Security-Policy. No deployment/server configuration is tracked.
- **Why it matters:** External font requests disclose a request to a third party, and this checkout does not establish CSP or other response headers for a deployed site.
- **Solution:** Decide whether to self-host the required fonts; configure CSP and other headers in the actual deployment layer, with only necessary sources. Document the deployment boundary rather than assuming app files control response headers.
- **Verification:** Inspect deployed response headers, exercise the app with CSP enforcement (including report-only rollout if appropriate), and verify fonts and routes still load without unexpected external requests.
- **Unknowns:** Hosting provider, runtime URL, headers, analytics/other injected scripts, and production privacy requirements.

### Q-05 — Add automated interaction and accessibility coverage

- **Priority / status:** P2; open.
- **Evidence and existing behavior:** `package.json` has no lint or accessibility scripts/configuration. `src/app.smoke.test.tsx` provides route smoke coverage, but historical `docs/BASELINE_AUDIT.md` explicitly says those tests do not exercise clicks, storage events, or layout. Automated accessibility coverage is absent.
- **Why it matters:** Typecheck, pure-function tests, and route rendering do not catch keyboard/focus regressions, inaccessible names/roles, or important interaction failures.
- **Solution:** Add a DOM-backed test environment and focused interaction tests for critical flows (import, evidence review, report/export, settings); add automated accessibility assertions and a small documented manual keyboard/screen-reader pass. Introduce lint only with an agreed rule set.
- **Verification:** Run the new tests in CI; include keyboard/focus and accessible-name checks for representative routes; ensure failure output is actionable and tests are deterministic.
- **Unknowns:** Target accessibility standard, supported browsers/assistive technology, and the project's desired lint policy.

### Q-06 — Reduce or budget the production JavaScript chunk

- **Priority / status:** P2; open.
- **Evidence and existing behavior:** `npm run build` on 2026-11-30 succeeded but emitted a 609.23 kB minified JS chunk (169.08 kB gzip), exceeding Vite's 500 kB warning threshold. Routes are part of the client SPA (`src/App.tsx`).
- **Why it matters:** Large initial downloads can increase load time and make future growth harder to notice; the build warning is informational, not a build failure.
- **Solution:** Measure route-level bundle composition, consider lazy-loading low-frequency pages and appropriate shared chunks, then set a threshold based on measured user impact rather than merely suppressing the warning.
- **Verification:** Run the production build and compare emitted chunk sizes and gzip output; smoke-test navigation, direct route loads, and loading/error states.
- **Unknowns:** Real deployment compression, caching, device/network profile, and user-perceived performance.

### Q-07 — Replace fixture-first onboarding without losing existing work

- **Priority / status:** P1 for real-user workflow; open.
- **Evidence and existing behavior:** `src/data/fixtures.ts`,
  `src/state/DemoStore.tsx` and `src/pages/Projects.tsx` seed the workspace
  and create template-backed projects. SQL import creates a separate project.
- **Why it matters:** A new user encounters fictional data before their own
  schema; template tables are not evidence about the user's database.
- **Solution:** Introduce blank-first user workspaces, explicitly isolated
  sample mode and a versioned, reversible migration for existing local data.
- **Verification:** Fresh-profile and legacy-state tests cover create, import,
  switching, reset and deletion without crossing the sample boundary.

### Q-08 — Surface persistence failures and recovery

- **Priority / status:** P1 for durable user data; open.
- **Evidence and existing behavior:** `src/state/DemoStore.tsx` catches
  localStorage write/remove exceptions without notifying the user.
- **Why it matters:** A blocked or full browser store can make edits appear
  successful while they are not saved.
- **Solution:** Expose persistence status and a recovery/export path; version
  stored records and preserve unreadable legacy bytes until explicitly resolved.
- **Verification:** Simulate quota, blocked storage, malformed and older data;
  assert visible failure, no silent overwrite and successful backup/recovery.

### Q-09 — Keep static parser uncertainty actionable

- **Priority / status:** P1 before broad schema claims; open.
- **Evidence and existing behavior:** `src/lib/sqlImport.ts`,
  `src/lib/sql/tokenize.ts` and `src/pages/ImportMigrations.tsx` support a
  bounded subset and report unsupported statements, but cannot reconstruct
  all catalog state or execute user migrations.
- **Why it matters:** Omitted dependencies, dynamic SQL, grants, roles and
  unsupported DDL can make a source-derived inventory incomplete.
- **Solution:** Improve source-linked diagnostics and explicitly distinguish
  detected, derived, authored and unknown data; never infer safety from silence.
- **Verification:** Ordered migrations, unsupported DDL, malformed statements
  and partial schemas retain diagnostics and cannot generate a secure verdict.

### Q-10 — Measure security-critical coverage and complexity

- **Priority / status:** P2; open.
- **Evidence and existing behavior:** `package.json` has no coverage command;
  historical Qlty identified complexity in `sqlImport.ts`, `tokenize.ts`,
  `pgtap.ts`, `Evidence.tsx` and `engine.ts`. Existing tests exercise these
  modules but no measured coverage result is recorded.
- **Why it matters:** Counts of tests or code smells do not establish coverage
  or demonstrate that trust boundaries were tested.
- **Solution:** Add genuine branch/line coverage reporting and reduce complexity
  incrementally around behavior-preserving seams without suppressing scanners.
- **Verification:** CI publishes real coverage and targeted negative tests for
  parser, generator and evidence boundaries; compare complexity before/after.

## Product boundaries — not defect findings

These are intentional constraints documented in `README.md`, `docs/SQL_IMPORT.md`, `docs/PGTAP_EXPORT.md`, and `docs/VERIFIED_EVIDENCE.md`; do not present them as detected vulnerabilities.

- No live DB reads/writes, authentication, or hosted-project scanning occur in the app. If live execution is ever proposed, require a separate design/security review, explicit user decision, least privilege, target verification, limits, and auditability.
- Static SQL inventory has partial grammar coverage; imported evidence is one self-declared artifact bound to a generated pack, not authenticated proof or a database-wide certification.
- `localStorage` is mutable, and demo outcomes are fictional. Preserve these labels and avoid upgrading a parsed/demo pass into a “secure” verdict.
- The pgTAP negative-control harness is destructive by design. Preserve the `RLSPECT_ALLOW_DISPOSABLE_RESET=1` opt-in, exact local target checks, cleanup/reset behavior, and clear warnings; do not run it against hosted or valuable databases.

## Tracking rules

Re-run both npm audit commands when dependencies change and refresh only the dated live snapshot; keep older audit records labelled as historical. Reassess priority if the app gains a backend, hosted database access, SSR, user accounts, or a production deployment configuration.
