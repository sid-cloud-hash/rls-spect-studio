# Competitive and Official-Source Research: RLS Testing and Analysis

**Research date:** 2026-11-30 (all "current" statements mean as of this date).
**Purpose:** Position RLSpect Studio against current RLS tooling. This file separates **Evidence** (read directly from a cited source) from **Analysis** (my inference). Anything I could not verify is listed under **Unknowns**.

## 0. Research method and limits (read first)

- `supabase.com`, `postgresql.org`, `pgtap.org`, `pypi.org` HTML pages and `supashield.app` were **not directly fetchable** from this environment (DNS failure or JS challenge). No page from those hosts was read in full.
- Substitute sources actually read via the GitHub API:
  - Supabase's own docs source: `supabase/supabase` repo, `apps/docs/content/guides/...` (the markdown that publishes to supabase.com/docs).
  - PostgreSQL's own docs source: `postgres/postgres` repo, `doc/src/sgml/ddl.sgml` (publishes to postgresql.org/docs).
  - pgrls README and `docs/PRECISION.md` (GitHub), the PyPI JSON API, SupaShield README and `package.json` (GitHub), the npm registry, and the `supabase/splinter` repo.
- A web search returned snippets of the pgrls PyPI page and supashield.app. I used them only to corroborate GitHub content.
- Vendor claims (pgrls, SupaShield) are the vendors' own statements. I did **not** install or run either tool.
- No pricing page was reachable. "Free/MIT" below comes from license files and metadata only. Hosted-service pricing is **not verified**.
- The pinned numbers (stars, versions) will change; each carries its observation date.

## 1. Official sources (URLs; content verified via GitHub source of the same docs)

| Topic | Published URL | Verified from (source file) |
|---|---|---|
| Postgres RLS semantics | https://www.postgresql.org/docs/current/ddl-rowsecurity.html | `postgres/postgres:doc/src/sgml/ddl.sgml:2938-2973, 2999, 3194-3247` |
| Supabase RLS guide | https://supabase.com/docs/guides/database/postgres/row-level-security | `supabase/supabase:apps/docs/content/guides/database/postgres/row-level-security.mdx:12, 66, 105-107, 617-627` |
| Supabase testing guide | https://supabase.com/docs/guides/database/testing | `supabase/supabase:apps/docs/content/guides/database/testing.mdx:1-60` |
| Supabase RLS testing with pgTAP | https://supabase.com/docs/guides/database/postgres/testing-row-level-security | `.../database/postgres/testing-row-level-security.mdx:1-30` |
| Supabase pgTAP extension page | https://supabase.com/docs/guides/database/extensions/pgtap | `.../database/extensions/pgtap.mdx` ("Testing RLS policies" section) |
| Supabase linter (Splinter) | https://github.com/supabase/splinter, docs at https://supabase.github.io/splinter | Repo README and `lints/*.sql` |
| pgTAP | https://pgtap.org, https://github.com/theory/pgtap | README ("pgTAP 1.3.5") |

Not found: I could not locate a Supabase docs page titled "Database Advisors" in the docs source. My search of `apps/docs/content/guides/database` did not return one. The advisor behaviour below therefore rests on the Splinter repo, which its README says is what Supabase deploys (see the "Deploying to supabase/supabase" section). The Studio UI itself was not inspected.

## 2. Evidence: PostgreSQL RLS behaviour (what any tool must model)

- With RLS enabled and no policy, a default-deny policy applies. Source: `ddl.sgml:2938`.
- Superusers and roles with `BYPASSRLS` always bypass RLS. Table owners normally bypass too, unless the table has `FORCE ROW LEVEL SECURITY`. Source: `ddl.sgml:2969-2973`.
- Permissive policies combine with OR and restrictive policies combine with AND. Source: `ddl.sgml:2999, 3194-3202`.
- Referential-integrity checks (unique, PK, FK) always bypass row security, so schema design can create covert-channel leaks. Source: `ddl.sgml:3234-3238`.
- Supabase says a table in an exposed schema without RLS is readable and writable by any role with a grant. Missing grants raise `42501` before any policy runs. `service_role` bypasses RLS. Views bypass RLS by default; Postgres 15+ views need `security_invoker = true`. Source: `row-level-security.mdx:12, 66, 72, 105-107, 619`.
- Supabase's recommended test path is pgTAP via `supabase test db`, with SQL files in `supabase/tests/database`. pgTAP provides `policies_are()`, `policy_roles_are()`, `policy_cmd_is()` and `results_eq()`. Source: `testing.mdx` and `pgtap.mdx`.
- pgTAP must be installed on the PostgreSQL server host and cannot be installed remotely. Latest GitHub release observed: v1.3.4 (2025-10-04); README says 1.3.5. Source: `theory/pgtap` README. License text: "Some rights reserved", with a permissive notice. I did not retrieve the license name, so I do not state it.

**Analysis:** the Postgres rules above (owner bypass, FORCE, BYPASSRLS, restrictive AND, view bypass, FK covert channels) are the checklist of semantics a "static-only" tool can misjudge. RLSpect Studio's existing positioning of "static inventory plus unexecuted pgTAP plus imported evidence" is consistent with them, but the static parser must be tested against each.

## 3. Comparison matrix

Observation date for all rows: 2026-11-30. "V" means vendor-stated. "S" means I saw it in source or metadata. I ran none of these tools.

| Dimension | pgrls | SupaShield | Supabase advisors (Splinter) | pgTAP + Supabase CLI | RLSpect Studio (this repo, per README) |
|---|---|---|---|---|---|
| Repo | https://github.com/pgrls/pgrls | https://github.com/Rodrigotari1/supashield | https://github.com/supabase/splinter | https://github.com/theory/pgtap, https://github.com/supabase/cli | this repo |
| License (S) | MIT (GitHub, PyPI) | MIT (GitHub, npm) | PostgreSQL license (GitHub) | CLI: MIT. pgTAP: not verified | not verified here |
| Price (S) | Free OSS; no paid tier found | Free OSS; no paid tier found | Part of Supabase; plan or price coverage **not verified** | OSS | not stated |
| Latest version | PyPI 0.57.1 (release 2026-10-19) | npm 0.3.0 (2026-02-07); `package.json` in repo says 0.2.1 | Last push 2026-11-27; no release numbers read | CLI v3.4.0 (2026-11-24); pgTAP v1.3.4 | n/a |
| Activity | Created 2026-04-24; 29 stars; last push 2026-11-21 | Created 2025-08-03; 104 stars; last push 2026-02-07 | 295 stars (page seen) | CLI 2,476 stars; pgTAP 1,178 stars | n/a |
| Language / install | Python 3.11+, `pip install pgrls` (V) | Node, `npm i -g supashield` | SQL lints, single query `splinter.sql` | SQL, CLI | Browser app |
| Needs live DB | Optional. Live DB, ephemeral Postgres via Docker from migrations, or offline `--sql-file` parse (V) | Yes. Connects with a Supabase DB URL (transaction pooler recommended) (V) | Yes, runs SQL against the catalog | Yes, pgTAP on the server | No. Never connects (per README) |
| Core approach | Static lint (68 rules per current README) plus Z3-based `verify` prover plus pytest plugin (V) | Probes real roles with rolled-back transactions, plus lint, coverage, snapshot/diff (V) | Catalog-query lints | Hand-written SQL assertions | Authored expectations, static import, demo, evidence import |
| Policy diff / CI gate | `snapshot` / `diff` classifies SAFE / BREAKING / REQUIRES_REVIEW / DANGEROUS; `pgrls pr` (V) | `snapshot` / `diff` (V) | None observed | Manual | None observed |
| Behavioural test of roles | pytest plugin; TS port `pgrls-test` on npm (V) | `test`, `test-storage`, `--as-user` (V) | No | Yes, by author | No (imports others' results) |
| Test export | none seen | `export-pgtap` (V) | none | n/a | Exports unexecuted pgTAP pack |
| Storage bucket RLS | not seen | Yes (V) | One lint: public bucket allows listing | by author | not stated |
| Auto-fix | `pgrls fix`, `generate` (V) | Fix hint text in output (V) | Remediation text/links only | none | none |
| CI output | text, JSON, SARIF, Markdown, HTML, PR-comment, GitHub annotations, JUnit, GitLab (V) | text, JSON (V) | Query rows | TAP | Local HTML report, JSON evidence |
| Scope claims | Framework-agnostic: Supabase, PostgREST, Hasura, Django, raw SQL (V) | Supabase-specific (V) | Supabase plus general Postgres lints | Any Postgres | Supabase-oriented |

### 3.1 pgrls: more detail
- **Evidence (S/V)**
  - README states 68 rules, 19 auto-fixable, tested on Postgres 15-18.
  - A search snippet of the GitHub tree page said 47 rules, 17 fixable. That is likely an older cached copy; the numbers differ across surfaces.
  - `pgrls verify` uses the Z3 SMT solver for five modes (anon, cross-tenant, write, escalation, reachability) and returns a counterexample row. With `--probe` it reproduces leaks live and reports "LEAK CONFIRMED".
  - Offline mode is "sound but partial": it skips rules needing catalog state (BYPASSRLS roles, SECURITY DEFINER, triggers) and lists them in `skipped_rules`. The README says an offline exit 0 is not a clean bill of health.
  - `docs/PRECISION.md` (pgrls 0.56.0) reports 100% precision and recall on a 23-case, hand-labelled corpus. It says itself this measures construct validity, not real-world false-positive rates.
  - The README calls itself "Beta — actively maintained."
- **Limitations (S):** Python 3.11+ is required. It is a young project with 29 stars and a single copyright holder. Supabase-specific storage and Studio integration was not seen.

### 3.2 SupaShield: more detail
- **Evidence (S/V)**
  - Commands: `audit`, `lint`, `coverage`, `init`, `test`, `test-storage`, `snapshot`, `diff`, `users`, `export-pgtap`.
  - Config lives in `.supashield/policy.yaml`. It declares per-role expected SELECT, INSERT, UPDATE and DELETE as ALLOW or DENY.
  - Safety claim: transactions are rolled back. The README disclaims liability and tells users to prefer staging or local.
  - Hosted site: https://supashield.app/ (seen only as a search snippet).
  - Latest release v0.3.0, 2026-02-07; no pushes since.
- **Limitations:**
  - Expectations are coarse (ALLOW/DENY per command). Row-level scoping such as "only own rows" is not visible in the documented YAML example.
  - It needs a live database URL.
  - Maintenance has been quiet for ~10 months as of the research date.

### 3.3 Supabase advisors / Splinter
- **Evidence (S):**
  - Lints include `0007_policy_exists_rls_disabled`, `0008_rls_enabled_no_policy`, `0013_rls_disabled_in_public`, `0015_rls_references_user_metadata`, `0024_rls_policy_always_true`, `0010_security_definer_view`, `0003_auth_rls_initplan`, `0006_multiple_permissive_policies`, `0023_sensitive_columns_exposed`, `0025_public_bucket_allows_listing`, and the SECURITY DEFINER function-exposure lints (0028-0032).
  - Each lint returns a common row interface: level ERROR/WARN/INFO, categories SECURITY/PERFORMANCE, remediation, `cache_key` for exclusions.
  - API-exposure lints use `pgrst.db_schemas`, defaulting to `public` only when unset.
  - README says the lints are deployed to Supabase production through a PR into `supabase/supabase`.
- **Limitations:** These are catalog checks. A lint such as `0024` matches policy text such as `USING (true)` after normalisation. They do not prove the semantic behaviour for a given user or tenant, and they do not execute role scenarios.
- **Unverified:** the Studio UI wording ("Security Advisor"), how often it runs, whether it is on every plan, and whether it can be called from CI. I did not find a documented CLI or API invocation.

### 3.4 Other adjacent products
- **pgTAP + `supabase test db`** (official path): free, flexible, can test real row visibility. The author writes everything, and it needs a running database. Source: `testing.mdx`.
- **Basejump `supabase-test-helpers`** (https://github.com/usebasejump/supabase-test-helpers): MIT. Helpers include `tests.rls_enabled()` and user-impersonation helpers. Last push 2024-05-15, so it is probably stale. I read only the README top.
- **Squawk** (https://github.com/sbdchd/squawk): Apache-2.0 SQL migration linter; last push 2026-11-30. I did **not** verify whether it has any RLS-specific rules. Treat it as adjacent for migration safety only.
- **DBeaver** (https://github.com/dbeaver/dbeaver): its README describes a
  database SQL client with schema editor, SQL editor, ER diagrams and AI chat.
  Its [diagram documentation](https://github.com/dbeaver/dbeaver/wiki/ER-Diagrams/Database-driver-PostgreSQL)
  says some diagram features depend on edition. These are vendor descriptions
  obtained through web-search excerpts on 2026-11-30, not independently tested.
  Connection setup and editions, RLS-specific coverage, generated RLS tests,
  reporting, CI, pricing and AI data handling were not verified. Opportunity:
  complement a general-purpose IDE rather than replicate it.
- **SQLFluff** (https://github.com/sqlfluff/sqlfluff): its README describes a
  configurable dialect-aware static SQL linter, local file linting and
  autofixes. Source: [README](https://raw.githubusercontent.com/sqlfluff/sqlfluff/main/README.md)
  and https://docs.sqlfluff.com/en/3.4.0/; web-search excerpts, 2026-11-30.
  RLS-specific analysis, runtime execution, reporting, CI, license and pricing
  were not independently checked. Opportunity: focus on authorization semantics
  and actual behavior, not general SQL formatting.
- **Prisma Postgres** (https://www.prisma.io/postgres): its product page
  describes hosted Postgres, database connections, Prisma Studio and an MCP
  server for running SQL. Vendor web-search excerpt observed 2026-11-30; this is
  a cloud/database and AI-agent adjacent product, not evidence of an RLS
  security analyzer. RLS coverage, policy test generation, CI, storage policy
  coverage, privacy and precise plan pricing were not verified. Opportunity:
  remain database/provider-neutral and avoid remote credentials by default.
- **Not researched:** Hasura/PostgREST built-in authorization, Neon, commercial SaaS RLS auditors, and other unnamed GitHub projects. No exhaustive market scan was done.

## 4. Analysis (inference, not verified fact)

1. **The nearest overlap is pgrls, not SupaShield.** pgrls has multi-surface offline analysis, policy diff, pytest-style tests and SARIF. It beats a browser-only static tool on analytic depth. It is MIT and free, so "more rules" is a weak differentiator for RLSpect Studio.
2. **SupaShield's niche is the same as RLSpect's expectations model** (declared ALLOW/DENY scenarios plus pgTAP export), but it executes against a live DB. RLSpect's differentiators in the README are non-execution, provenance-separated evidence, and pessimistic classification of imported TAP/pg_prove output. These are plausible gaps. I found no equivalent "evidence integrity" features in the three competitor READMEs, but I did not read their source.
3. **Supabase advisors are the baseline users already get**, so a new tool must show value beyond them: expected-vs-observed regression tracking and behavioural proof.
4. **A "Studio-style, offline, no-credentials" workflow is a safety advantage** given that SupaShield and pgrls-live need DB credentials. This is a hypothesis about user preference, not a tested finding.
5. **Risk:** pgrls's offline mode already parses `.sql` files, which overlaps RLSpect's static import. Its README admits partial coverage; RLSpect should state the same kind of limit.

## 5. Unknowns

- Real-world accuracy of pgrls and SupaShield (not run).
- Paid or hosted tiers of any competitor, and Supabase advisor availability per plan.
- pgTAP's exact license name.
- Whether Studio's Security Advisor adds checks beyond Splinter's repo.
- Actual usage and download numbers. I did not retrieve them.
- Whether the rule-count discrepancy in pgrls (47 vs 68) is just stale caching.
- Whether any competitor has a browser or GUI workbench. I found none, but that is absence of evidence, not proof.
- Other RLS testing vendors not found by my queries.
