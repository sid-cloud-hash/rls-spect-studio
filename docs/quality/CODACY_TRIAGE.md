# Codacy findings triage (13 December 2026)

Codacy reported 71 new issues on pull request #7 (2 critical, the rest minor). The 50 that
Codacy's check exposes were reviewed one by one. None is an exploitable problem in the
shipped app. Summary:

| Group | Count | Verdict |
| --- | --- | --- |
| "Absolute rule without escape hatch" in `CLAUDE.md` | 13 | Not code. Style lint for AI-agent instruction files; the rules are intentionally absolute. Markdown is now excluded (`.codacy.yml`). |
| Duplicate headings in `CHANGELOG.md` | 2 | Expected by the Keep a Changelog format (each version has Added/Changed). Excluded with markdown. |
| Broken reference in `CLAUDE.md` | 1 | False positive: the file is `docs/SQL_IMPORT.md`, named in a table row whose path column says `docs/`. |
| `RegExp` built from a variable in `src/lib/pgtap.ts` (critical) | 2 | False positive. Both patterns are built once from module constants (`keyword()` over fixed words), never from user input, and are anchored with no nested quantifiers. Kept as is: a literal regex would be far harder to review. |
| `fs` read/write with a non-literal path | 7 | Build and test scripts reading paths they compute themselves or receive from the CI workflow. They do not run in the app. |
| "HTML passed to function" / "unencoded return value" | 9 | Tests and `downloadText`: the reports passed there are built with `escapeHtml` on every user-derived value (covered by `report.test.ts`, `verifiedReport.test.ts`, `clientReport.test.ts`). |
| "Generic object injection sink" | 5 | Lookups in typed `Record`s keyed by union types (`ExecutionStatus`, test fixtures). Not reachable with arbitrary keys. |
| Style: void arrow shorthand, non-null assertions, unused names, empty arrow, always-truthy conditional | 11 | Readability only, mostly in tests. Left to normal refactoring. |

The other 21 issues are not exposed by the Codacy check output; they belong to the same files
and rule types. Codacy is not a required check for merging.

## Pull request #15 (same day)

Codacy flagged 16 new issues on the live demo and client report work. The three style ones
(two void arrow shorthands in `ClientReportPanel.tsx`, one non-null assertion in its test) are
fixed. The rest are false positives of the kinds above:

- "Hardcoded tokens" in `.github/workflows/pages.yml`: the line is the `id-token: write`
  permission GitHub requires for Pages deployment. No token is stored.
- `fs` with non-literal paths in `scripts/generate-sample-report.mts` and the e2e test: paths
  come from the `SAMPLE_REPORT` constants or from Playwright's download folder.
- HTML passed to `downloadText` and `expect`: the client report escapes every user-derived value
  (`clientReport.test.ts` checks this with `<script>` input).
- Object injection in `ClientReportPanel.tsx`: lookups keyed by the `FindingSeverity` union.

Security review of the code itself relies on the project's own gates: ESLint, strict
TypeScript, the HTML-escaping tests, the ReDoS rules in `CLAUDE.md`, the dependency audit job
and the pgTAP negative controls.

## Full clean-up of `main` (13 December 2026)

Codacy listed 363 open issues on `main`. This pass worked through every group. About 240 are
fixed in code. About 120 are false positives or findings that don't apply to this repo; each is
listed here with the reason and, where possible, suppressed only at that spot.

### Fixed in code

| Group | Count | What changed |
| --- | --- | --- |
| Void returned from an arrow shorthand | 114 | Handlers use braces, so they no longer look like they return a value. |
| Unnecessary condition / optional chain | 57 | The guards were right; the types were wrong. Lookups that can miss now say so (`Array.prototype.at`, `tokenAt` in `sqlImport.ts`, `Partial` lookup tables), so the guards are needed in the type system too. |
| "Mixed HTML" variable names | about 31 | Variables named `html` that hold an escaped report are now `markup`; `Modal.tsx` checks `instanceof HTMLElement` instead of casting; the CLI usage text in `check-rls-mutation.mjs` no longer uses angle brackets. |
| Non-null assertions | 12 | Tests use `expectDefined` (`src/test/expectDefined.ts`); `main.tsx` throws a clear error if `#root` is missing; `Runs.tsx` filters with `flatMap`. |
| `!important` in CSS | 10 | Replaced by a more specific selector (evidence banner, insight note, deny text, matrix corner, builder form, result detail row). |
| Misused promises, empty functions, `??` | 10 | Async click handlers are called with `void`; test stubs return `undefined`; ternaries became `??`. |
| `RegExp` from a variable in an e2e test | 2 | The URL check uses a predicate on `searchParams` instead. |
| Object injection in TAP metadata | 1 | `META_KEYS` is a `Map`. Before, a header such as `# constructor:` resolved to `Object`'s constructor. Covered by a new test. |
| File length of `Landing.tsx` | 1 | The page copy moved to `src/pages/landingContent.ts`. |

The same review found the identity tables (`IDENTITY_BY_ID`, `IDENTITY_KINDS`,
`IDENTITY_UUIDS`) had the prototype problem as well: an identity id such as `__proto__` from
saved data resolved to `Object.prototype`. They are now built by `lookupTable`
(`src/lib/lookup.ts`) with no prototype, covered by `lookup.test.ts`.

### Not applicable, with the reason

| Group | Count | Why it stays |
| --- | --- | --- |
| `no-unused-vars` on parameter names in function types (`DemoStore.tsx`, `ToastProvider.tsx` and others) | 21 | The base ESLint rule doesn't understand TypeScript type signatures; TypeScript requires the names. The project's own lint uses `@typescript-eslint/no-unused-vars`, which passes. Fix on Codacy's side: in Code patterns, turn off the base `no-unused-vars` for ESLint, or let Codacy use the repo's ESLint configuration file. |
| `!important` in `print.css` and the reduced-motion blocks of `base.css` and `workspace.css` | about 29 | Print and reduced-motion overrides must win over every screen style, including inline ones. Suppressed with a `stylelint-disable` comment that gives this reason. |
| Generic object injection sink | 17 | Lookups keyed by TypeScript unions (`ExecutionStatus`, `MatrixState`, `FindingSeverity`) or by the prototype-free tables above. Arbitrary keys can't reach an object prototype. |
| `fs` with a non-literal path | 13 | Build scripts and tests reading paths they compute or receive from CI. They never run in the app. |
| Agent-instruction lint in `CLAUDE.md` and `SECURITY.md` | 14 | Not code; the rules are deliberately absolute, and the "missing file" is `docs/SQL_IMPORT.md`. The old `**/*.md` exclude missed root files, so `.codacy.yml` now also lists `*.md`. |
| File length (over 500 lines) | 11 | `package-lock.json` is generated and now excluded. Four test files and `fixtures.ts` are data. Five app modules (`sqlImport.ts`, `pgtap.ts`, `demoState.ts`, `Evidence.tsx`, `engine.ts`) are long but cohesive; splitting them is a separate refactor with its own tests. |
| TSQLLint `SET` rules | 8 | TSQLLint is for Microsoft SQL Server. These are PostgreSQL migrations, so `.codacy.yml` turns TSQLLint off for `*.sql`. |
| "Mixed HTML" in tests | about 5 | `HTMLElement.prototype` in `Modal.test.tsx` and the `<b>Sid</b>` input that proves the client report escapes names. |
| `RegExp` from a variable in `pgtap.ts` | 2 | Built once from module constants, anchored, no nested quantifiers. |
| Duplicate headings in `CHANGELOG.md` | 2 | Keep a Changelog repeats Added/Changed/Fixed per version. Excluded with markdown. |
| Raw HTML join in `insights.ts` | 1 | The joined text is SQL with `<owner_column>`-style placeholders. They are deliberate: pasted unedited, the SQL fails instead of running. The text renders as escaped React text and escaped report HTML. |
| Hard-coded token in `pages.yml` | 1 | `id-token: write` is the OIDC permission GitHub Pages needs; no token is stored. Marked with an inline `nosemgrep`. |

Counts marked "about" come from Codacy's grouped view, which doesn't list every issue one by one
without signing in.
