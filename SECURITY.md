# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.x | Yes |
| < 1.0 | No |

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub private vulnerability reporting:
open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a
public issue for a suspected vulnerability.

Include the affected version or commit, reproduction steps, and a minimal input (SQL file,
TAP output or saved state) with any secrets removed. Maintainers will acknowledge the report,
investigate, and coordinate a fix and disclosure through the advisory.

## Scope

RLSpect Studio is a client-side application. It never connects to a database, executes SQL,
authenticates users or calls a network API. Imported files are parsed as text in the browser.
The opt-in pgTAP harness (`scripts/`, `supabase/`, `.github/workflows/pgtap-e2e.yml`) executes
generated SQL only against a disposable local Supabase stack.

In scope:

- SQL injection in generated pgTAP SQL (identifiers, literals or comments derived from
  imported, persisted or user-authored data that escape quoting).
- Regular-expression denial of service (ReDoS) or unbounded work in the SQL import parser,
  tokenizer, or TAP / pg_prove / JSON evidence parsers.
- Cross-site scripting in the app or in exported HTML reports.
- Unsafe handling of `localStorage` state: unvalidated fields, silent data loss, or
  state that causes code execution or misleading results.
- Any path by which demo data could be presented as imported or observed evidence.

Out of scope:

- Results of demo runs. They are deterministic fictional simulations and make no claim about
  any real database. A pass in the app or a report is not a security claim.
- The security of your own Supabase project or policies. Mismatches and missing tests are
  product findings, not vulnerabilities in RLSpect Studio.
- The local Supabase test stack configuration (`supabase/config.toml`), which is intended
  only for disposable local testing.
