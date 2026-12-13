# Threat model

Status: proposed, 2026-11-30. Current app is an offline-oriented static
analysis/export/import UI, not the proposed executor. This document does not
authorize new connections, credential collection or execution.

## Assets, actors and boundaries

Assets: source migrations (possibly sensitive), project scenarios, imported
evidence, reports, pack identity, developer machine, local database contents,
credentials, CI tokens and release artifacts. Actors: legitimate developer,
reviewer, malicious migration/evidence author, compromised dependency/action,
malicious web origin, and operator with access to local storage or test DB.
Trust boundaries: file to browser parser; browser state to report; browser to
downloaded artifact; user to separately invoked CLI; CLI to local process and
database; artifacts to CI/import; dependency and action to build.

Assume uploaded SQL, TAP, filenames, JSON, database messages and reports are
untrusted. A user may import crafted input, operate on a shared machine, or
misidentify a database. No signature scheme currently authenticates evidence.
Browser same-origin compromise can read stored data; local-first is not
equivalent to encrypted or offline. `index.html` currently loads Google Fonts,
so network egress is not zero; verify all network requests before making any
offline promise.

## Threats and controls

| Threat | Required control and verification |
| --- | --- |
| SQL mistaken for safe data and executed | Static parsing never executes SQL. Explicit separate review/consent before any setup or test execution; document arbitrary migration, function, trigger and fixture side effects. Test with destructive-looking source that must remain inert in browser. |
| Wrong target or destructive test | Default to disposable local test targets; verify instance identity, environment and authorization independently of URL/hostname; refuse ambiguity, hosted or linked targets. No production credentials, unsafe fallback or silent reset. Test spoofed endpoints, symlinks, wrong ports and failure cleanup. |
| Credential exposure | No browser credential collection, persistence, CLI argument/log/report secrets or automatic upload. Use least privilege and short-lived local mechanisms; inspect child process environments and error output. Any future secret storage requires platform review and explicit consent. |
| RLS bypass or false conclusion | Account for superuser, BYPASSRLS, table owner and FORCE RLS, inherited privileges and grants; test actual role/identity and preflight capabilities. Existing preflight is a minimum, not exhaustive policy semantics. Denied privilege is not automatically proof of RLS enforcement. |
| Hidden SQL behavior | SECURITY DEFINER and `search_path`, views including `security_invoker` version differences, partitions, inheritance, triggers, rewrite rules and dynamic SQL require explicit modeling or unknown/manual review. Policies do not simply inherit like columns: check actual per-relation semantics and query path rather than assuming inherited policies. |
| Supabase-specific auth | JWT claims and storage authorization are separate, version-specific surfaces. Do not claim coverage unless actual role, claims and storage operations are tested with controlled fixtures. |
| Forged or mixed evidence | Validate bounded input, format, numbering, plan, identity and scenario mapping; retain raw TAP and origin, flag malformed, incomplete or contradictory data. Hashes are not signatures and cannot prove execution. Do not merge demo and real results; test tampering and re-import. |
| Malicious files and resource exhaustion | Bound file count, bytes, statements, nesting and execution time; avoid pathological parser behavior, unsafe paths and untrusted HTML. Test large, malformed and adversarial inputs; current import already has limits but comprehensiveness is not established. |
| Local companion invocation | No shell interpolation of untrusted names, path traversal, uncontrolled executable resolution or trusting any webpage as a caller. Use explicit command invocation, argument arrays, controlled working directory and narrow OS privileges; test malicious names and cancellation. |
| Supply chain/CI | Pin and review immutable actions, minimize permissions, disable unnecessary credential persistence, avoid publishing secrets and scan artifacts/dependencies. Assess actual advisory exploitability; no scanner exclusions to manufacture grades. |
| Network and telemetry | Default no telemetry/remote SQL transmission; disclose and remove or obtain consent for external assets. Explicit opt-in and separate data disclosure for any future AI provider or remote functionality. Test network requests, including fonts and updates. |

## Severity, evidence, and response

Static patterns are **potential findings**, not confirmed vulnerabilities.
Runtime failures mean the particular test failed, not necessarily exploitation;
confirmation requires context and human verification. Unsupported and unknown
are first-class states. Record source, version, confidence, rationale, scope,
and reviewer decision. Never promote an incomplete result to pass.

Before any execution feature ships: document target verification, destructive
operations, credential lifecycle, supply chain, local IPC (if any), logs,
recovery and incident reporting; conduct security review and adversarial tests
on all supported OSes. Confirm exact PostgreSQL-version behavior against
official docs and runtime tests. Upstream reference:
https://www.postgresql.org/docs/current/ddl-rowsecurity.html and
https://supabase.com/docs/guides/database/postgres/row-level-security
(accessibility at research time may vary).
