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
