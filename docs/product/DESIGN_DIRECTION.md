# Design direction

Status: specification, not a redesign. Observation on 2026-11-30: the running
desktop overview uses a dark green palette, left navigation, serif display
headings, a fictional profile and prominent demo agreement chart; demo labels
are visible but the sample is the initial workspace. The current mark
(`src/components/ui/Brand.tsx`) is a nested geometric hexagon; tokens define
ink/paper themes, density and typography (`src/styles/tokens.css`). The visual
inspection is a single desktop viewport, not a completed accessibility audit.

## Identity

Design an original compact mark combining a simplified stacked-database
silhouette, shield outline and a single verification check. Avoid competing
product shapes and perform a trademark/originality review before release.
At 16x16, prioritize silhouette and check, remove interior detail, use
pixel-aligned strokes and test at actual resolution. Supply monochrome vector,
light/dark variants, favicon and desktop icon sizes, plus documentation and
GitHub usage rules. Do not assert recognizability until tested with users.

## Workbench interaction

1. First visit: **Create workspace** and **Import migrations** primary;
   **Explore sample** secondary with explicit sandbox label and exit.
2. Context header: project, source revision, environment and evidence kind.
   Never display a simulated result with an actual execution badge.
3. Navigation groups: Project (schema, policies), Design (scenarios, matrix),
   Verify (pack, execution, evidence), Review (findings, changes, reports).
   Preserve existing deep links through a migration.
4. Schema/policy views use searchable, filterable, keyboard-operable data tables,
   with location, status and unknowns. Dense rows remain readable at 200% zoom.
5. Finding detail shows rule, evidence/source span, confidence, affected
   operation/role, why it matters, limitations, and next safe action. Distinguish
   suggestion from confirmed vulnerability and show stale evidence.
6. Pack and execution detail separate generated, locally executed and imported
   provenance, target disclosure and trust limitations. Use text/icons as well
   as color for statuses; do not aggregate sample and real evidence.

## System and acceptance

Use semantic tokens for surfaces, text, focus, severity and provenance in both
themes; retain sensible existing tokens where possible. Set WCAG 2.2 AA as
target: verify contrast, visible focus, meaningful labels, keyboard reachability,
modal focus/escape/restoration, live error announcements, reflow and zoom with
automated and manual screen-reader testing. Respect OS reduced motion and make
overrides clear. Provide distinct loading, empty, unsupported, offline,
storage-full, execution-error and success states with an actionable next step.
Responsive navigation must remain operable at 320 CSS pixels; wide grids may
scroll with headers and context retained. Do not hide critical provenance in
hover-only tooltips. Test ink/paper themes, keyboard-only flows and all icon
sizes before approval. Typography should support legible dense data, not
prioritize marketing display treatments over engineering content.
