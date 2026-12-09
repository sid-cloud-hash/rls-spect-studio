# Contributing to RLSpect Studio

Thanks for your interest. Bug reports, parser test cases and focused pull requests are all
welcome. Please read the [Code of Conduct](CODE_OF_CONDUCT.md) first, and report security
issues privately as described in [SECURITY.md](SECURITY.md).

## Setup

- Node.js 22 or newer. The repository pins the version in `.nvmrc` (`nvm use`).
- Install with `npm ci` only; the lockfile is committed and CI verifies it.

```bash
npm ci
npm run dev
```

## Gates

Run these before opening a pull request. CI runs the same checks.

```bash
npm run lint          # ESLint
npm run typecheck     # tsc --noEmit
npm test              # Vitest unit and interaction tests
npm run build         # typecheck + production build
npm run test:e2e      # Playwright end-to-end tests (Chromium)
```

If you change the pgTAP generator (`src/lib/pgtap.ts`) or the harness
(`src/lib/e2e/harness.ts`), regenerate the committed pack and commit the result; CI fails on
drift:

```bash
npm run test:e2e:generate
```

The optional pgTAP end-to-end check needs Docker and the Supabase CLI. It runs only against a
disposable local stack:

```bash
supabase start && supabase db reset && supabase test db
```

## Coding rules

Follow the **Rules** section of [CLAUDE.md](CLAUDE.md). In short:

- Honesty and provenance: demo results stay `demo-*`; unknown or partial evidence never
  becomes a pass; no "secure" or "certified" wording.
- No runtime I/O in `src/`: no network calls, database clients or credentials.
- Generated SQL must be injection-safe: route every interpolated value through
  `qIdent` / `qLiteral` / `commentText` and add a test for new interpolation sites.
- Output is deterministic: no `Date.now()` or `Math.random()` in generated packs,
  simulations or insights.
- Parser and engine changes need a Vitest case with the exact SQL or TAP input, plus an
  update to the matching contract document in `docs/`.

## Branches and pull requests

- Branch from `main` and keep each pull request to one change.
- Describe what changed and why, and link the related issue.
- Add or update tests for behavior changes; all gates must pass.
- Do not commit secrets, real project data or unredacted TAP output.
- Note user-visible changes in [CHANGELOG.md](CHANGELOG.md) under `Unreleased`.
