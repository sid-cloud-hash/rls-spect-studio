# Implementation roadmap

Estimates are rough engineering-person-week ranges, excluding unknown review,
user research and external dependencies; they are not commitments. Security and
accessibility are continuous, with a final independent release gate. Scope and
acceptance refer to [requirements](PRODUCT_REQUIREMENTS.md), [architecture](ARCHITECTURE_DECISIONS.md)
and [threat model](THREAT_MODEL.md). Prioritize a small complete vertical slice
over many superficially complete modules.

| Phase / estimate | Objective, scope and likely modules | Dependencies, risks and tests | Acceptance and completion evidence |
| --- | --- | --- | --- |
| 0 Discovery / 1–3 weeks | Research, inventory, decisions, documentation (`docs/product`, `docs/quality`). | Access to current research, source and Qlty may limit confidence; validate links and existing tests. | Dated evidence and explicit unknowns, actionable risks, consistent decisions, reviewed docs and baseline test results. |
| 1 Foundation / 2–4 weeks | Secure CI and dependency remediation; measurable coverage, persistence safety and hotspots (`.github/workflows`, `package*.json`, `src/state`, parser/evidence modules). | Phase 0; dependency upgrades can break builds or semantics. Test parser/evidence regressions, audit validation, CI and reproducible install. | No unresolved genuine critical/high release risks; scanners enabled; clean install, tests, typecheck, build and trustworthy coverage report in CI; documented remaining findings and ownership. |
| 2 Real workspace / 2–4 weeks | Blank/import-first onboarding, sample namespace isolation, migration and recovery (`src/state`, `src/pages`, `src/data`). | Phase 1; loss/mixing of prior state. Test migration, quota, corrupted state and no fixture substitution. | New user imports own schema in empty workspace; sample never contaminates real projects; existing state migrates/backs up; visible failure states. |
| 3 Schema intelligence / 3–6 weeks | Improve ordered migration parsing, role/grant/policy inventory, source spans and explicit unsupported findings (`src/lib/sql*`, `src/pages/PolicyInventory`). | Phase 2; PostgreSQL semantic complexity and false assurance. Golden migrations, malformed input, differential tests against disposable Postgres catalog where feasible. | Supported subset documented; every unsupported construct visible; no static-only result presented as runtime proof. |
| 4 Scenarios and generation / 3–6 weeks | Guided identity/operation expectations, isolation cases, reproducible pgTAP pack and mapping (`src/pages/ScenarioBuilder`, `src/lib/pgtap.ts`). | Phases 2–3; unsafe fixtures or unsupported SQL. Unit, integration and negative tests of allow/deny and cross-tenant cases. | Own imported project produces deterministic scoped pack; unrepresentable cases block or are explicit unknown; export is labeled unexecuted. |
| 5 Local execution and evidence / 4–8 weeks | Prototype/package opt-in companion and validated raw evidence handoff (`scripts`, new companion, `src/lib/evidence`, `src/pages/Evidence`). | Phases 1–4, ADR-001 gate; target misidentification or unsafe SQL. Disposable Postgres/Supabase E2E, six existing negative controls, spoofed target, malformed TAP, OS matrix and consent tests. | User executes supported pack against verified disposable local target, imports evidence with exact scope and provenance; refusal works for ambiguous/remote targets; manual export fallback remains. |
| 6 Regression and remediation / 3–6 weeks | Compare schema/policy/test revisions, coverage map, evidence-backed recommendations (`src/lib`, reports and history). | Phases 3–5; diffs and stale evidence can imply false completeness. Test renames, changed policies, unknowns, stale packs and reviewer overrides. | Changed and untested cases visible; every recommendation links to evidence, confidence and limitation; no automatic fix execution. |
| 7 Design and identity / 3–6 weeks | Implement design spec, accessible navigation, original icon and responsive detail views (`src/components`, `src/styles`, `index.html`). | Phase 2 onward; run research earlier, implement alongside vertical slice as capacity permits. Visual, keyboard, screen-reader, 320px, 200% zoom and contrast checks. | WCAG 2.2 AA target verified for supported workflows, 16px mark tested, states and provenance legible in both themes. |
| 8 Release hardening / 3–6 weeks | Threat review, performance budgets, OS installation, accessibility, CI and reproducible release (`.github`, docs, all critical paths). | Phases 1–7; unresolved unknowns and platform variance. Security review, adversarial imports, live negative controls, user testing, release rehearsal. | Documented support matrix and limitations; no genuine unresolved critical/high release blockers; measured coverage/security/performance, recovery instructions, signed/reproducible release process as feasible. |

For credit-efficient execution, split work by stable module boundaries after
each design decision; use targeted tests and reviewed small diffs. Parallelize
independent research or platform validation, not overlapping edits. Keep
evidence and security invariants as shared acceptance tests; record decisions
once and avoid repeated speculative agent passes. End each phase with actual
commands, artifact links and unresolved issues rather than a grade-only claim.

**Next implementation milestone:** Phase 1: baseline current CI/dependency
findings, pin reviewed actions and eliminate credential persistence, establish
real coverage and preserve PR #2 evidence regression controls. Do not weaken
security checks or apply unreviewed major dependency upgrades.
