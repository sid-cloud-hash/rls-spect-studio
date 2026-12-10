import { IDENTITY_BY_ID } from '../data/fixtures';
import {
  evidenceLabels,
  expectedLabels,
  observationSourceLabels,
  observedLabels,
  outcomeLabels,
  summarizeResults,
} from './classify';
import { escapeHtml, formatDateTime } from './format';
import type { Project, Run, Suite } from './types';

export interface ReportInput {
  run: Run;
  suite?: Suite;
  project?: Project;
  preparedBy: string;
  generatedAt: Date;
  includeReviewQueue?: boolean;
}

export function reportFileName(run: Run): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `rls-spect-demo-report-${run.id}-${stamp}.html`;
}

const e = escapeHtml;

export function buildReportDocument({
  run,
  suite,
  project,
  preparedBy,
  generatedAt,
  includeReviewQueue = true,
}: ReportInput): string {
  const summary = summarizeResults(run.results);
  const generated = formatDateTime(generatedAt.toISOString());
  const reviewItems = run.results.filter(
    (result) => result.outcome === 'review' || result.outcome === 'fail',
  );

  const rows = run.results
    .map((result) => {
      const identity = IDENTITY_BY_ID[result.identityId];
      return `<tr>
        <td><span class="mono">${e(result.table)}</span><br><span class="op">${e(result.operation)}</span></td>
        <td>${e(identity?.shortLabel ?? result.identityId)}</td>
        <td>${e(result.rationale)}</td>
        <td>${e(expectedLabels[result.expected])}</td>
        <td>${e(observedLabels[result.actual])}</td>
        <td>${e(evidenceLabels[result.evidence])}</td>
        <td>${e(observationSourceLabels[result.provenance.source])}${result.provenance.simulated ? ' <span class="op">(simulated)</span>' : ''}</td>
        <td><span class="outcome outcome--${result.outcome}">${e(outcomeLabels[result.outcome])}</span></td>
      </tr>`;
    })
    .join('\n');

  const reviewList =
    reviewItems.length > 0
      ? `<section>
          <h2>Review queue</h2>
          <p class="lede">These items disagree with intent or lack evidence. They are questions for a human, not vulnerability findings.</p>
          <ul class="review-list">
            ${reviewItems
              .map((result) => {
                const identity = IDENTITY_BY_ID[result.identityId];
                return `<li>
                  <div class="review-head">
                    <strong>${e(result.table)} ${e(result.operation)} · ${e(identity?.label ?? result.identityId)}</strong>
                    <span class="outcome outcome--${result.outcome}">${e(outcomeLabels[result.outcome])}</span>
                  </div>
                  <p><strong>Rationale:</strong> ${e(result.rationale)}</p>
                  <p><strong>Evidence notes:</strong> ${e(result.evidenceNotes)}</p>
                  <p><strong>Provenance:</strong> ${e(observationSourceLabels[result.provenance.source])} — ${e(result.provenance.description)}</p>
                  <p class="muted">Expected ${e(expectedLabels[result.expected])} · observed ${e(observedLabels[result.actual])} · ${e(evidenceLabels[result.evidence])}</p>
                </li>`;
              })
              .join('\n')}
          </ul>
        </section>`
      : `<section><h2>Review queue</h2><p class="lede">No review or mismatch items were recorded in this simulated run.</p></section>`;

  const reviewSection = includeReviewQueue ? reviewList : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${e(run.id)} · RLSpect Studio demo report</title>
<style>
  :root { color-scheme: light; --ink: #17221d; --muted: #5b655d; --line: #d8d2c2; --paper: #f7f2e7; --accent: #216c57; --violet: #6654a4; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e8e2d4; color: var(--ink); font: 14px/1.55 "Segoe UI", system-ui, sans-serif; }
  .page { max-width: 940px; margin: 32px auto; background: var(--paper); padding: 48px 52px; border: 1px solid var(--line); }
  header.doc-head { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid var(--ink); padding-bottom: 18px; }
  .brand { font: 600 13px/1.3 "Segoe UI", sans-serif; letter-spacing: .14em; text-transform: uppercase; }
  .brand span { display: block; color: var(--muted); letter-spacing: .08em; font-weight: 400; margin-top: 4px; }
  .demo { border: 1px solid var(--violet); color: var(--violet); border-radius: 999px; padding: 4px 10px; font-size: 10px; letter-spacing: .12em; font-weight: 600; height: fit-content; }
  h1 { font: 400 40px/1.08 Georgia, "Times New Roman", serif; letter-spacing: -.02em; margin: 28px 0 6px; }
  .sub { color: var(--muted); margin: 0 0 24px; font-size: 15px; }
  h2 { font: 400 22px/1.2 Georgia, serif; margin: 32px 0 8px; }
  .lede { color: var(--muted); margin: 0 0 14px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 20px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 14px 0; margin: 0 0 20px; }
  .meta div { display: grid; gap: 2px; }
  .meta dt { font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
  .meta dd { margin: 0; font-weight: 600; }
  .warning { border: 1px solid var(--violet); background: #f3eefc; color: #3c315f; padding: 12px 15px; border-radius: 6px; font-size: 12px; }
  .summary { display: grid; grid-template-columns: 150px 1fr; gap: 24px; align-items: center; }
  .agreement { border-right: 1px solid var(--line); padding-right: 20px; }
  .agreement strong { display: block; font: 400 54px/1 Georgia, serif; color: var(--accent); }
  .agreement span { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .08em; }
  .counts { display: flex; flex-wrap: wrap; gap: 10px 22px; margin: 0; padding: 0; list-style: none; }
  .counts li { font-size: 12px; color: var(--muted); }
  .counts b { display: block; font: 600 20px/1.2 "Segoe UI", sans-serif; color: var(--ink); }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th { text-align: left; text-transform: uppercase; letter-spacing: .07em; font-size: 9.5px; color: var(--muted); border-bottom: 1px solid var(--ink); padding: 8px 8px; }
  td { border-bottom: 1px solid var(--line); padding: 8px 8px; vertical-align: top; }
  tbody tr { break-inside: avoid; }
  .mono, .op { font-family: Consolas, "SFMono-Regular", monospace; }
  .op { color: var(--muted); font-size: 10px; letter-spacing: .08em; }
  .outcome { display: inline-block; border: 1px solid var(--line); border-radius: 999px; padding: 1px 7px; font-size: 10px; white-space: nowrap; }
  .outcome--pass { border-color: #7ba997; color: #1d5c45; background: #edf5f1; }
  .outcome--review { border-color: #b79551; color: #73551a; background: #fbf4e3; }
  .outcome--fail { border-color: #b06a5c; color: #7a2f23; background: #faeeea; }
  .outcome--not-tested { border-color: #a9a79f; color: #5d5b53; }
  .outcome--privileged { border-color: #b9b3cf; color: #534b70; background: #f2eff8; }
  .review-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
  .review-list li { border: 1px solid var(--line); padding: 12px 14px; break-inside: avoid; }
  .review-list p { margin: 4px 0 0; font-size: 12px; }
  .review-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
  .muted { color: var(--muted); }
  ul.limits { margin: 0; padding-left: 18px; color: var(--ink); font-size: 12.5px; }
  ul.limits li { margin-bottom: 6px; }
  footer.doc-foot { border-top: 2px solid var(--ink); margin-top: 30px; padding-top: 12px; font-size: 10.5px; color: var(--muted); display: flex; justify-content: space-between; gap: 20px; }
  @media print {
    @page { margin: 14mm 12mm; }
    body { background: #fff; font-size: 11.5px; }
    .page { margin: 0; max-width: none; border: 0; padding: 0; background: #fff; }
    h1 { font-size: 32px; }
    a { color: inherit; text-decoration: none; }
    .warning, .outcome, .review-list li { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="doc-head">
    <div class="brand">RLSpect Studio<span>RLS regression workbench</span></div>
    <span class="demo">DEMO · SIMULATED DATA</span>
  </header>

  <h1>RLS regression report</h1>
  <p class="sub">${e(suite?.name ?? 'Demo suite')} · ${e(project?.name ?? 'Demo project')} · schema <span class="mono">${e(project?.schema ?? 'demo')}</span></p>

  <dl class="meta">
    <div><dt>Run</dt><dd class="mono">${e(run.id)}</dd></div>
    <div><dt>Started</dt><dd>${e(formatDateTime(run.startedAt))}</dd></div>
    <div><dt>Timing</dt><dd>Not measured in demo mode</dd></div>
    <div><dt>Prepared by</dt><dd>${e(preparedBy)}</dd></div>
    <div><dt>Generated</dt><dd>${e(generated)}</dd></div>
    <div><dt>Status</dt><dd>Demo complete</dd></div>
    <div><dt>Execution mode</dt><dd class="mono">${e(run.executionMode)}</dd></div>
  </dl>

  <p class="warning"><strong>Simulated report.</strong> ${e(run.provenance.description)} Every expected and observed value in this document is fictional demo data. This is not a security certification and does not prove that any system is safe.</p>

  <h2>Decided agreement</h2>
  <div class="summary">
    <div class="agreement"><strong>${summary.decided > 0 ? `${summary.agreementPct}%` : '—'}</strong><span>of decided checks agree</span></div>
    <ul class="counts">
      <li><b>${summary.pass}</b>agree with intent</li>
      <li><b>${summary.review}</b>need review</li>
      <li><b>${summary.fail}</b>mismatch</li>
      <li><b>${summary.notTested}</b>not tested</li>
      <li><b>${summary.privileged}</b>privileged · excluded</li>
    </ul>
  </div>
  <p class="lede">Agreement is pass ÷ (pass + mismatch) over decided checks. Review items remain unconfirmed; not-tested and privileged checks are excluded. Simulated observations never substitute for pgTAP output.</p>

  <h2>Results by scenario</h2>
  <table>
    <thead><tr><th>Object</th><th>Identity</th><th>Rationale</th><th>Expected</th><th>Observed</th><th>Evidence</th><th>Provenance</th><th>Outcome</th></tr></thead>
    <tbody>
      ${rows}
    </tbody>
  </table>

  ${reviewSection}

  <h2>How to read this report</h2>
  <ul class="limits">
    <li>Expected permission is authored by the operator; observed result is a simulated demo observation. They are never conflated.</li>
    <li>Every row names its provenance. All rows in this report are simulated; none is pgTAP or database output.</li>
    <li>Agreement counts only decided checks: pass ÷ (pass + mismatch). Reviews stay unconfirmed and excluded.</li>
    <li>Unknown observations and absent evidence remain in review. They are never converted into “safe”.</li>
    <li>A mismatch is a question for investigation, not proof of a vulnerability. No policy is labelled vulnerable here.</li>
    <li>The Supabase <span class="mono">service_role</span> bypasses RLS. It appears only as privileged context and is excluded from scoring.</li>
    <li>RLSpect Studio has no database connection, authentication or live RLS execution.</li>
  </ul>

  <footer class="doc-foot">
    <span>RLSpect Studio · demo report generated locally in the browser</span>
    <span>${e(run.id)} · ${e(generated)}</span>
  </footer>
</main>
</body>
</html>`;
}
