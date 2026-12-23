# CLAUDE.md — RLSpect Studio

Local-first RLS regression workbench for Supabase. Static SQL import → policy inventory →
authored expected-access checks → deterministic demo runs → unexecuted pgTAP pack → imported
TAP evidence → reports. **The app never connects to a database, executes SQL, or calls a
network API.** Only the test harness (`scripts/`, `supabase/`, `pgtap-e2e.yml`) runs SQL, and
only against a disposable local Supabase stack.

## Architecture

| Path | Role |
| --- | --- |
| `src/lib/sql/tokenize.ts` | SQL tokenizer (strings, dollar quotes, comments, identifiers) |
| `src/lib/sqlImport.ts` | Static parser: tables, RLS enable/force, policies → inventory + warnings |
| `src/lib/engine.ts`, `classify.ts` | Seeded deterministic demo simulation and outcome classification |
| `src/lib/insights.ts` | Deterministic advisory observations |
| `src/lib/staticFindings.ts`, `clientReport.ts`, `sampleReport.ts` | Static RLS rules RLS-001..007 and the client report; sample in `docs/sample-report/` from `examples/vulnerable-demo/` (`npm run report:sample`, drift-tested) |
| `src/lib/ciCheck.ts`, `scripts/rlspect-action.mts`, `action.yml` | GitHub Action: same static rules as annotations, job summary and a pass/fail gate; bundle in `action/dist` (`npm run build:action`, drift-checked in CI) |
| `src/lib/pgtap.ts` | pgTAP pack + README generator (pure, deterministic, hashed) |
| `src/lib/evidence/` | TAP / pg_prove / JSON evidence parsing, matching, run classification |
| `src/lib/report.ts`, `verifiedReport.ts` | Demo report and verified-evidence report/export (HTML-escaped) |
| `src/lib/demoState.ts` | Persisted state shape, validation, versioned migration (`CURRENT_STATE_VERSION`) |
| `src/lib/e2e/harness.ts`, `scripts/generate-pgtap-e2e.mts` | Generates the committed pack in `supabase/tests/` |
| `src/state/DemoStore.tsx` | Single React context store; persists to `localStorage` key `rls-spect-studio:v1` |
| `src/pages/`, `src/components/{ui,workspace,marketing}/` | Routes (see `src/App.tsx`) and UI |
| `.github/workflows/pages.yml`, `release.yml` | Live demo on GitHub Pages (`RLSPECT_BASE` sub-path build) and release assets; see `docs/LIVE_DEMO.md`, `docs/RELEASING.md` |
| `src/data/fixtures.ts` | Demo fixtures and identities |
| `supabase/migrations/`, `supabase/tests/` | Harness schema (`public.tasks`) and generated pgTAP test |
| `docs/` | Contracts: `SQL_IMPORT.md`, `PGTAP_EXPORT.md`, `VERIFIED_EVIDENCE.md`, `PGTAP_INTEGRATION_TESTING.md` |

## Commands

```bash
npm ci                      # Node 22 (.nvmrc); only supported install (lockfile committed)
npm run dev                 # Vite dev server
npm run lint                # ESLint (flat config: typescript-eslint, react-hooks, jsx-a11y)
npm run typecheck           # tsc --noEmit (src, scripts, e2e, configs)
npm test                    # Vitest (node env; `// @vitest-environment jsdom` per file)
npx vitest run src/lib/sqlImport.test.ts   # single file
npm run test:coverage       # Vitest + v8 coverage; thresholds on src/lib/** in vite.config.ts
npm run build               # tsc --noEmit && vite build
npm run test:e2e            # Playwright (Chromium) against the built app on :4173
npm run test:e2e:generate   # regenerate supabase/tests pack; commit the result
npm run report:sample       # regenerate docs/sample-report; commit the result
supabase start && supabase db reset && supabase test db   # pgTAP E2E (needs Docker + Supabase CLI 3.1.0)
```

Gate before every commit: `npm run lint && npm run typecheck && npm test && npm run build`. If you touch
`pgtap.ts` or `e2e/harness.ts`, also run `npm run test:e2e:generate` and commit the regenerated
pack — CI fails on drift (`git status --porcelain -- supabase/tests` must be empty).
If the local Chromium differs from the pinned Playwright, set `PLAYWRIGHT_CHROMIUM_PATH`.

## Rules

- **Honesty is the product.** Demo results are always provenance `demo-*`; never infer
  `imported`/`observed` from demo data. Unknown or partial evidence never becomes a pass.
  Wording such as "secure" or "certified" is forbidden in UI, reports and docs.
- **No runtime I/O.** No `fetch`, DB clients, auth, or credentials in `src/`. Imported files
  are parsed as text, never executed or uploaded.
- **Generated SQL must be injection-safe.** Every identifier/literal/comment from imported,
  persisted or user-authored data goes through `qIdent`/`qLiteral`/`commentText` in `pgtap.ts`;
  add a test for any new interpolation site.
- **No false passes in pgTAP.** A deny assertion must prove *RLS* denied it (SQLSTATE `42501`
  alone also matches a missing GRANT). Model PostgreSQL semantics exactly: permissive OR,
  restrictive AND, USING falls back for WITH CHECK, SELECT policies gate RETURNING/WHERE.
  When unsure, exclude the case with a stated reason rather than generate it.
  CI reruns the pack with RLS disabled and requires every deny to fail
  (`scripts/check-rls-mutation.mjs`): deny descriptions must contain "denied", allow
  descriptions must not, and no assertion may change rows a later assertion relies on.
- **Untrusted input:** respect `SQL_IMPORT_LIMITS` / `EVIDENCE_LIMITS`; avoid backtracking
  regexes on user input (no unanchored `\s+…$` patterns — use `trimEnd()` or manual scans);
  HTML exports must escape every user-derived string.
- **Persisted state** is untrusted: validate every field in `normalize*` before use; never
  overwrite unreadable saved data silently. Shape changes bump `CURRENT_STATE_VERSION` and add a migration + test in
  `demoState.test.ts`.
- **Determinism:** pack generation, simulation and insights are pure functions of input
  (seeded, no `Date.now()`/`Math.random()` in outputs); pack hashes must stay stable.
- TypeScript `strict` with `noUnusedLocals`/`noUnusedParameters`; no `any`, no `@ts-ignore`.
- Reuse existing UI primitives in `src/components/ui/` and helpers in `src/lib/` before adding
  new ones. No new runtime dependencies without a clear need.
- Parser/engine changes need a Vitest case with the exact SQL/TAP input; update the matching
  contract doc in `docs/` when behaviour changes.
- Keep the `rollup` → `@rollup/wasm-node` alias and `overrides` entry identical (Windows
  workaround; npm fails with `EOVERRIDE` otherwise).
