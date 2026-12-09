# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
- Generated assertions model SELECT-policy visibility gating for UPDATE, DELETE and
  RETURNING.
- Evidence matching considers only assertions present in the generated pack.
- Fonts are self-hosted and the production build applies a Content-Security-Policy; the app
  makes no external runtime requests.
- Upgraded to React Router 7 and a current Vitest release.
- CI runs on Node.js 22.

### Fixed

- Static SQL import:
  - `DO` blocks are flagged for manual review instead of being skipped silently.
  - `DROP TABLE` removes the table and its policies from the inventory.
  - `ALTER TABLE ... FORCE` / `NO FORCE ROW LEVEL SECURITY` are tracked.
  - Combined `ALTER TABLE` actions in one statement are parsed.
  - More variants of the owner-policy pattern (`auth.uid() = owner`) are recognized.
  - `USING` is applied as the `WITH CHECK` fallback where PostgreSQL does so.
  - Tokenizer handles dollar-quoted bodies and `BEGIN ATOMIC` function bodies correctly.
- Unreadable saved state is preserved under a backup key instead of being overwritten.
- Storage quota errors and concurrent edits from multiple tabs are handled without data loss.

### Security

- Removed backtracking regular expressions (ReDoS) from the TAP parser and SQL tokenizer.
