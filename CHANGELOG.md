# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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

### Changed

- Matrix actions stay scoped to the selected suite or project.
- Resetting the demo keeps the "Remember demo changes" choice.
- Stored passes require a complete TAP plan; evidence and audit validation close several
  edge cases.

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
