# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- GitHub Action (`action.yml`): runs the static review on a migrations folder in CI, annotates each
  finding on its file and line, writes a job summary, and fails at a chosen severity (`fail-on`).
  The bundle in `action/dist` is built by `npm run build:action`; CI fails if it is out of date and
  runs the action on the Notely sample.

## [1.1.0] - 2026-12-23

### Added

- RLS-008: views in `public` without `security_invoker`, and materialized views, are reported because they skip row level security. The Notely sample now includes one.
- Write policies that only check `auth.uid() IS NOT NULL` or `auth.role() = 'authenticated'` are reported like `true`, since any signed-in user passes them.
- Open uploads to `storage.objects` are High; tables with only restrictive policies are reported (RLS-006).
- A **Request a reviewed RLS check** issue form. The landing page's "Reviewed for you" option
  links to it, so requests arrive on GitHub without a personal email on the page.
- Static review rules RLS-001 to RLS-007 on imported migrations: RLS never enabled, always-true
  write policies, inserts that accept any owner, admin checks on `user_metadata`, anonymous
  read-all, RLS with no policies, and write policies without a `TO` clause.
- Client report: the policy inventory page lists findings by severity and downloads a
  standalone HTML report (scope, findings with plain-English fixes, tables reviewed, limits).
- Notely, a fictional, deliberately vulnerable schema in `examples/vulnerable-demo`, loadable
  with **Try a vulnerable sample**, and the committed sample report built from it
  (`npm run report:sample`; a test fails on drift).
- Live demo on GitHub Pages (`.github/workflows/pages.yml`, `docs/LIVE_DEMO.md`); builds accept a
  sub-path through `RLSPECT_BASE`.
- Runtime preflight in generated pgTAP packs: before any fixture, the file aborts when the
  table is missing, has RLS disabled, `authenticated` can bypass RLS or effectively owns the
  table without `FORCE`, a user-defined trigger or rewrite rule could mask results, or INSERT,
  schema or sequence privileges are missing.
- Destructive negative controls for the local pgTAP harness (`scripts/run-pgtap-negative-controls.sh`).
- Partitioned-table INSERT case (K) in the harness; the pack now has eleven assertions.
- `foreign-scenario` exclusion: a check from another project or suite is never emitted.
- Report-only dependency audit job that validates `npm audit` reports fail-closed.
- Settings > Demo storage shows whether the latest change was saved or cleared, with a retry
  button when clearing fails.
- Product discovery, threat model and quality baseline documents in `docs/`.
- Standalone Windows launcher: `RLSpect-Studio-x64.exe` serves the bundled demo on `127.0.0.1:41731` only, accepts GET and HEAD, and opens the default browser; CI builds it and starts it on native Windows.

### Changed

- Code quality clean-up from the Codacy review: click handlers that start async work say so explicitly,
  index lookups that can miss are typed as possibly missing, tests no longer use non-null
  assertions, and CSS `!important` is kept only for print and reduced-motion overrides. See
  `docs/quality/CODACY_TRIAGE.md`.
- Generated pgTAP packs set `standard_conforming_strings` on right after `begin;`, so quoted
  values read exactly as written whatever the server default is.
- The release workflow builds and tests with a read-only token, and a separate job that runs
  no project code attaches the files to the release. Workflow checkouts no longer keep the
  token on disk.
- The landing page leads with checking your own migrations and the sample report. The
  fictional three-tier pricing is replaced by the free self-serve tool and a reviewed-for-you
  option, and the page shows the real version number.
- The Overview page has a **Check your migrations** action, and the workspace footer no longer
  calls imported files fictional.
- Releases can be published from the GitHub website; the release workflow attaches the build
  zip and the sample report to an existing release (`docs/RELEASING.md`).
- README opens with the problem, the live demo, the sample report and the checks.
- Matrix actions stay scoped to the selected suite or project.
- Resetting the demo keeps the "Remember demo changes" choice.
- Stored passes require a complete TAP plan; evidence and audit validation close several
  edge cases.

### Fixed

- `REFERENCES auth.users` without a column list is now read as a foreign key to `auth.users (id)`, so owner columns are found and generated pgTAP fixtures insert valid users.
- Policies for `service_role` alone are no longer reported as open.
- An open permissive policy narrowed by a restrictive owner check is no longer reported.
- `ALTER TABLE ... DISABLE ROW LEVEL SECURITY` is reported even when the table is defined outside the imported files, and RLS-001 says when existing policies have no effect.
- An UPDATE policy with an owner check in USING but `WITH CHECK (true)` is now Medium with an accurate explanation.
- `supabase db dump` files: grants, comments, indexes and similar statements no longer count as needing review, the statement limit is 5000, psql meta-commands no longer swallow the next statement, and `CREATE OR REPLACE` statements are labelled correctly.
- Saved data stays inside the browser's storage quota: the evidence history keeps the newest
  50 records, imported version strings are shortened, and only the newest three backups of
  damaged saved data are kept.
- An error on one workspace page now shows on that page only, with the menu still usable,
  instead of replacing the whole app.
- TAP metadata headers named after JavaScript object members (for example `# constructor:`)
  are ignored instead of being read as environment fields.
- Identity ids from saved data or imported files that match object member names (such as
  `__proto__`) no longer resolve to a built-in object, which could break the matrix search and
  generated pgTAP SQL.
- A report link for a run that is missing or still running no longer opens a different completed run.
- **Reset local data** makes a backup before clearing saved data and stops without clearing if the backup fails.
- Turning off demo storage in one tab is no longer undone by updates from another tab, and an in-progress demo run is not marked complete by another tab's update.

## [1.0.0] - 2026-12-09

First public release.

### Added

- `auth.users` foreign-key fixture in the pgTAP harness so generated inserts reference real
  local auth users.
- Ownership-hijack assertion: generated packs check that a user cannot reassign a row's
  owner to another user.
- Error boundary around the application shell.
- ESLint configuration and `npm run lint`.
- jsdom interaction tests, test coverage reporting (`npm run test:coverage`) and Playwright
  end-to-end tests (`npm run test:e2e`).
- Dependabot configuration.
- MIT license, security policy, contributing guide, code of conduct, issue and pull request
  templates.

### Changed

- pgTAP deny assertions require the row-level security violation message, not only SQLSTATE
  `42501` (which also matches a missing GRANT).
- INSERT/UPDATE allow assertions are generated only when a matching owner SELECT policy
  makes the row visible; otherwise they are excluded with `select-visibility-unproven`.
- The test-pack page always generates the full suite pack, so its hash matches the one
  evidence import recomputes (per-check selection was removed).
- Workspace routes load as a separate chunk; the landing page no longer downloads them.
- Evidence matching considers only assertions present in the generated pack.
- Fonts are self-hosted and the production build applies a Content-Security-Policy; the app
  makes no external runtime requests.
- Upgraded to React Router 7, Vite 7 and Vitest 5 (`npm audit` reports 0 vulnerabilities).
- CI runs on Node.js 22 with actions pinned to commit SHAs, job timeouts and concurrency
  limits; tagged releases publish a zipped build.

### Fixed

- Static SQL import:
  - `DO` blocks are flagged for manual review instead of being skipped silently.
  - `DROP TABLE` removes the table and its policies from the inventory.
  - `ALTER TABLE ... FORCE` / `NO FORCE ROW LEVEL SECURITY` are tracked.
  - Combined `ALTER TABLE` actions in one statement are parsed.
  - More variants of the owner-policy pattern (`auth.uid() = owner`) are recognized.
  - `USING` is applied as the `WITH CHECK` fallback where PostgreSQL does so.
  - Tokenizer no longer treats `$` inside identifiers as a dollar quote and keeps
    `BEGIN ATOMIC` function bodies as one statement.
- Execution-target classification checks hosted terms first, so names such as
  `remote prod db.localhost` are no longer classed as local.
- Unreadable saved state is preserved under a backup key instead of being overwritten.
- Storage quota errors and concurrent edits from multiple tabs are handled without data loss.

### Security

- Removed backtracking regular expressions (ReDoS) from the TAP parser and SQL tokenizer.
- Persisted projects and inventories are validated field by field before use.
- Imported timestamps are sanitised before being written into generated SQL comments.
