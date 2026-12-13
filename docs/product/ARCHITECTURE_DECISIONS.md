# Architecture decisions

Status: proposed, 2026-11-30; implementation requires design review and the
gates below. Current application boundaries remain unchanged.

## ADR-001: local-first browser workbench and opt-in companion

**Context.** Static import/export works without database access, but an
external manual run is a significant adoption barrier. Actual testing needs
an execution boundary that a browser alone cannot safely provide.

| Criterion | A: browser/export | B: browser + local CLI | C: Tauri 2 desktop | D: cloud service |
| --- | --- | --- | --- | --- |
| Credentials/privacy | No credentials in app; source in browser | User controls local process and credentials; no browser secret handling | Local OS storage possible; native permissions need review | Server secret custody and tenant isolation required |
| Setup/UX | Lowest install, manual execution | Additional install/runtime and command; guided handoff | Single packaged app possible, larger install and native tool setup | Simple web entry; account/network/connection setup |
| Windows/macOS/Linux | Browser dependent | Must package and test each OS; no shell-only assumptions | Native packaging and signing on each OS | Browser plus secure network path |
| Execution/Supabase | User runs externally | Explicit disposable local PostgreSQL/Supabase execution | Native coordinator can invoke controlled tools | Remote execution/network and powerful credentials |
| Maintenance/cost | Lowest, but incomplete workflow | Moderate: versioned CLI, compatibility and packaging | Rust/native UI bridge, installers and updates | Operations, auth, secrets, monitoring, incident response |
| Testing/scaling | Static unit tests; manual runtime integration | Process/DB integration and local CI artifacts; natural team scaling through CI | Native integration/desktop release matrix | Distributed security and reliability tests; hosted multi-tenancy |

**Decision.** Start with B, retaining A as a complete manual/offline fallback.
Keep existing React/TypeScript. Prototype a small versioned local companion,
initially invoked by an explicit user command rather than a browser-controlled
daemon. It consumes an explicitly exported manifest/pack, validates version,
identity and target, runs only against an explicitly selected disposable local
environment, and emits raw evidence plus provenance for browser import. Do not
silently apply uploaded migrations: setup and execution are distinct,
consented actions; SQL and fixtures can have side effects. The initial workflow
must not accept a production/remote connection. Test on Windows, macOS and Linux
before claiming portability. Packaging language and distribution are not yet
decided; choose after a small installation/security spike, not by assumption.

No background server, browser-to-local privileged bridge, persistent database
secrets, remote database endpoint or automatic migration execution is approved
by this ADR. A future bridge requires separate threat model, origin/CSRF
protection, authentication, user consent, and review. A loopback address alone
is not an authorization boundary. Verify target identity, not merely host text;
fail closed when local/disposable status cannot be established. Never offer an
unconditional destructive reset.

**Consequences.** Setup remains nonzero, but the workflow gains reproducible
local execution and remains usable without the companion. This is not a
promise of automatic support for all migrations or Postgres versions. Revisit C
if installation studies show the CLI is a major barrier and native packaging
is maintainable; revisit D only after explicit consent, a separate threat model,
credentials design and business need. Do not infer native filesystem access
from the browser.

## ADR-002: evidence is typed, scoped and independently verifiable

Keep static analysis, generated tests, simulation, actual local test results,
imported artifacts and human review as distinct provenance kinds. Preserve raw
TAP, pack identity and environment metadata; revalidate on load/import.
Classify missing, malformed, contradictory, stale, unsupported or unmapped
evidence as incomplete/unknown, never pass. An imported file may claim local
execution; without authenticated provenance the claim is not proof. Hashes
establish consistency of identified bytes, not author identity, execution or
integrity against a malicious party who can recompute them. Existing
`docs/VERIFIED_EVIDENCE.md` and PR #2 rules are a minimum, not a feature to
relax. A test result applies to its exact environment and scenarios only.

## ADR-003: preserve uncertainty in source analysis

Treat imported SQL as untrusted text, never execute it during import. Parse
supported statements with source locations and warnings; represent unresolved,
unsupported and missing catalog information explicitly. Migrations can be
order-dependent and functions, extensions, dynamic SQL, grants and actual
database configuration may change effective access. Do not infer a secure
runtime state from source alone. Parser replacement or Postgres catalog
introspection is a separate evaluated decision, not a Phase 0 rewrite.

## ADR-004: project data and identity

Separate sample and user namespaces with durable project IDs and a versioned
storage schema. Migrate existing browser state without erasing it, offer
explicit backup/export and recovery, and make quota, blocked storage and
corruption visible. Design revision and evidence links so project, suite,
scenario, pack and environment identities cannot be interchanged. Browser
storage is accessible to scripts on the origin and is not a secrets vault.
Conflict resolution, retention and storage technology remain design work.
