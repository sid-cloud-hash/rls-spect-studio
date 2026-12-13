import { escapeHtml, formatDateTime } from './format';
import type { ExecutionInsight } from './insights';
import { INSIGHT_DISCLAIMER } from './insights';
import {
  assertionResultLabels,
  executionStatusLabels,
  evidenceFormatLabels,
  matchLabels,
  scenarioStatusLabels,
  targetClassLabels,
} from './evidence/engine';
import type { ExecutionEvidence } from './types';

export interface VerifiedReportInput {
  evidence: ExecutionEvidence;
  insights: ExecutionInsight[];
  preparedBy: string;
  generatedAt: Date;
}

const e = escapeHtml;

export function verifiedReportFileName(evidence: ExecutionEvidence): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `rls-spect-verified-${evidence.id}-${stamp}.html`;
}

export function evidenceJsonFileName(evidence: ExecutionEvidence): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `rls-spect-evidence-${evidence.id}-${stamp}.json`;
}

function statusHeadline(evidence: ExecutionEvidence): string {
  if (evidence.status === 'passed') return 'Parsed assertions passed';
  if (evidence.status === 'failed') return 'Parsed assertions failed';
  return 'Incomplete evidence';
}

/**
 * Builds a standalone, print-friendly verified execution report. The document
 * is derived exclusively from one parsed execution artifact; demo runs are
 * never mixed in. Invalid evidence is refused outright.
 */
export function buildVerifiedReportDocument({
  evidence,
  insights,
  preparedBy,
  generatedAt,
}: VerifiedReportInput): string {
  if (evidence.status === 'invalid') {
    throw new Error('Invalid evidence cannot be used to build a verified execution report.');
  }

  const generated = formatDateTime(generatedAt.toISOString());
  const imported = formatDateTime(evidence.createdAt);
  const executed = evidence.executedAt ? formatDateTime(evidence.executedAt) : 'Not recorded';
  const env = evidence.environment;
  const pack = evidence.packIdentity;
  const failures = evidence.records.filter((record) => record.status === 'failed');
  const missing = evidence.records.filter((record) => record.status === 'missing');
  const unmatched = evidence.assertions.filter((assertion) => assertion.match !== 'matched');

  const assertionRows = evidence.assertions
    .map(
      (assertion) => `<tr class="row--${assertion.result}">
        <td class="mono">${assertion.number === null ? '—' : assertion.number}</td>
        <td><span class="res res--${assertion.result}">${e(assertionResultLabels[assertion.result])}</span></td>
        <td class="mono">${e(assertion.scenarioId ?? 'unlisted')}</td>
        <td>${e(assertion.description)}</td>
        <td>${e(matchLabels[assertion.match])}</td>
      </tr>`,
    )
    .join('\n');

  const recordRows = evidence.records
    .map(
      (record) => `<tr class="row--${record.status === 'failed' ? 'fail' : record.status}">
        <td class="mono">${e(record.scenarioId)}</td>
        <td class="mono">${e(record.table)}<br><span class="muted">${e(record.operation)}</span></td>
        <td class="mono">${e(record.identityId)}</td>
        <td>${e(record.expected)}</td>
        <td><span class="res res--${record.status === 'passed' ? 'pass' : record.status === 'failed' ? 'fail' : 'skip'}">${e(scenarioStatusLabels[record.status])}</span></td>
      </tr>`,
    )
    .join('\n');

  const failureBlocks = failures
    .map((record) => {
      const related = insights.filter(
        (insight) => insight.kind === 'failed-assertion' && insight.scenarioIds.includes(record.scenarioId),
      );
      const assertion = evidence.assertions.find(
        (item) => item.scenarioId === record.scenarioId && item.match === 'matched',
      );
      return `<li class="failure">
        <div class="failure__head">
          <strong class="mono">${e(record.scenarioId)}</strong>
          <span class="res res--fail">failed</span>
        </div>
        <p>${e(record.table)} · ${e(record.operation)} · expected <strong>${e(record.expected)}</strong> · identity <span class="mono">${e(record.identityId)}</span></p>
        ${assertion?.have ? `<p class="diag"><span class="mono">have:</span> ${e(assertion.have)}</p>` : ''}
        ${assertion?.want ? `<p class="diag"><span class="mono">want:</span> ${e(assertion.want)}</p>` : ''}
        ${related
          .map(
            (insight) => `<p><strong>Possible cause:</strong> ${e(insight.body)}</p>
              ${insight.suggestionSql ? `<pre class="sql">${e(insight.suggestionSql)}</pre>` : ''}`,
          )
          .join('')}
        <p class="muted">${e(INSIGHT_DISCLAIMER)}</p>
      </li>`;
    })
    .join('\n');

  const missingList = missing.length
    ? `<ul class="plain">${missing
        .map(
          (record) =>
            `<li><span class="mono">${e(record.scenarioId)}</span> · ${e(record.table)} ${e(record.operation)} · expected ${e(record.expected)}</li>`,
        )
        .join('')}</ul>`
    : '<p class="muted">Every authored scenario had at least one assertion.</p>';

  const unmatchedList = unmatched.length
    ? `<ul class="plain">${unmatched
        .map(
          (assertion) =>
            `<li><span class="mono">${e(assertion.number === null ? '—' : String(assertion.number))}</span> · ${e(matchLabels[assertion.match])} · ${e(assertion.description)}</li>`,
        )
        .join('')}</ul>`
    : '<p class="muted">Every assertion carried a known, unique scenario id.</p>';

  const otherInsights = insights.filter(
    (insight) => !failures.some((record) => insight.scenarioIds.includes(record.scenarioId)),
  );
  const insightList = otherInsights.length
    ? `<ul class="plain">${otherInsights
        .map(
          (insight) =>
            `<li><strong>${e(insight.title)}</strong><br>${e(insight.body)}</li>`,
        )
        .join('')}</ul>`
    : '<p class="muted">No additional deterministic observations.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${e(evidence.id)} · RLSpect Studio verified execution report</title>
<style>
  :root { color-scheme: light; --ink: #17221d; --muted: #5b655d; --line: #d8d2c2; --paper: #f7f2e7; --accent: #216c57; --warn: #73551a; --fail: #7a2f23; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e8e2d4; color: var(--ink); font: 14px/1.55 "Segoe UI", system-ui, sans-serif; }
  .page { max-width: 980px; margin: 32px auto; background: var(--paper); padding: 48px 52px; border: 1px solid var(--line); }
  header.doc-head { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid var(--ink); padding-bottom: 18px; }
  .brand { font: 600 13px/1.3 "Segoe UI", sans-serif; letter-spacing: .14em; text-transform: uppercase; }
  .brand span { display: block; color: var(--muted); letter-spacing: .08em; font-weight: 400; margin-top: 4px; }
  .badge { border: 1px solid var(--accent); color: var(--accent); border-radius: 999px; padding: 4px 10px; font-size: 10px; letter-spacing: .12em; font-weight: 600; height: fit-content; white-space: nowrap; }
  .badge--fail { border-color: var(--fail); color: var(--fail); }
  .badge--warn { border-color: #b79551; color: var(--warn); }
  h1 { font: 400 40px/1.08 Georgia, "Times New Roman", serif; letter-spacing: -.02em; margin: 28px 0 6px; }
  .sub { color: var(--muted); margin: 0 0 24px; font-size: 15px; }
  h2 { font: 400 22px/1.2 Georgia, serif; margin: 32px 0 8px; }
  h3 { font: 600 13px/1.3 "Segoe UI", sans-serif; text-transform: uppercase; letter-spacing: .08em; margin: 22px 0 6px; }
  .lede { color: var(--muted); margin: 0 0 14px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 20px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 14px 0; margin: 0 0 20px; }
  .meta div { display: grid; gap: 2px; }
  .meta dt { font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
  .meta dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
  .warning { border: 1px solid #b79551; background: #fbf4e3; color: #4b3a16; padding: 12px 15px; border-radius: 6px; font-size: 12px; }
  .hash { font: 11px/1.5 Consolas, "SFMono-Regular", monospace; overflow-wrap: anywhere; }
  .summary { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin: 12px 0 6px; }
  .summary div { border: 1px solid var(--line); padding: 10px 12px; }
  .summary strong { display: block; font: 400 28px/1 Georgia, serif; }
  .summary span { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: .08em; }
  .summary .s--fail strong { color: var(--fail); }
  .summary .s--pass strong { color: var(--accent); }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th { text-align: left; text-transform: uppercase; letter-spacing: .07em; font-size: 9.5px; color: var(--muted); border-bottom: 1px solid var(--ink); padding: 8px; }
  td { border-bottom: 1px solid var(--line); padding: 8px; vertical-align: top; overflow-wrap: anywhere; }
  tbody tr { break-inside: avoid; }
  .row--fail td { background: #faeeea; }
  .mono { font-family: Consolas, "SFMono-Regular", monospace; }
  .res { display: inline-block; border: 1px solid var(--line); border-radius: 999px; padding: 1px 7px; font-size: 10px; white-space: nowrap; }
  .res--pass { border-color: #7ba997; color: #1d5c45; background: #edf5f1; }
  .res--fail { border-color: #b06a5c; color: #7a2f23; background: #faeeea; }
  .res--skip, .res--unknown { border-color: #b79551; color: var(--warn); background: #fbf4e3; }
  ul.plain { margin: 0; padding-left: 18px; font-size: 12.5px; }
  ul.plain li { margin-bottom: 8px; }
  ul.failures { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
  .failure { border: 1px solid #d9b3a8; padding: 12px 14px; break-inside: avoid; background: #fffaf8; }
  .failure__head { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
  .failure p { margin: 6px 0 0; font-size: 12px; }
  .diag { color: var(--muted); }
  pre.sql { background: #f0ece0; border: 1px solid var(--line); padding: 10px 12px; font: 11px/1.55 Consolas, "SFMono-Regular", monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  .muted { color: var(--muted); }
  footer.doc-foot { border-top: 2px solid var(--ink); margin-top: 30px; padding-top: 12px; font-size: 10.5px; color: var(--muted); display: flex; justify-content: space-between; gap: 20px; }
  @media print {
    @page { margin: 14mm 12mm; }
    body { background: #fff; font-size: 11.5px; }
    .page { margin: 0; max-width: none; border: 0; padding: 0; background: #fff; }
    h1 { font-size: 32px; }
    .warning, .res, .badge, .failure { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="doc-head">
    <div class="brand">RLSpect Studio<span>Verified execution evidence</span></div>
    <span class="badge badge--${evidence.status === 'passed' ? 'pass' : evidence.status === 'failed' ? 'fail' : 'warn'}">${e(statusHeadline(evidence).toUpperCase())}</span>
  </header>

  <h1>${evidence.status === 'incomplete' ? 'Execution report' : 'Verified execution report'}</h1>
  <p class="sub">${e(pack?.suiteName ?? 'Unbound suite')} · ${e(pack?.projectName ?? 'Unbound project')} · ${e(evidenceFormatLabels[evidence.format])}</p>

  <dl class="meta">
    <div><dt>Execution</dt><dd class="mono">${e(evidence.id)}</dd></div>
    <div><dt>Imported</dt><dd>${e(imported)}</dd></div>
    <div><dt>Executed</dt><dd>${e(executed)}</dd></div>
    <div><dt>Prepared by</dt><dd>${e(preparedBy)}</dd></div>
    <div><dt>Generated</dt><dd>${e(generated)}</dd></div>
    <div><dt>Status</dt><dd>${e(executionStatusLabels[evidence.status])}</dd></div>
    <div><dt>Source file</dt><dd>${e(evidence.sourceFileName)}</dd></div>
    <div><dt>Plan</dt><dd>${evidence.plan === null ? 'Not declared' : evidence.plan}</dd></div>
    <div><dt>Artifact hash</dt><dd>${evidence.errors.length === 0 ? 'Recomputed from imported bytes' : 'Unverified'}</dd></div>
  </dl>

  <p class="warning"><strong>Scope.</strong> This report is derived only from one imported execution artifact. It proves what that artifact recorded for one generated pack; it does not certify the database, prove who ran the tests, or cover untested tables and identities.</p>

  <h2>Assertion summary</h2>
  <div class="summary">
    <div><strong>${evidence.totals.total}</strong><span>planned assertions</span></div>
    <div class="s--pass"><strong>${evidence.totals.passed}</strong><span>passed</span></div>
    <div class="s--fail"><strong>${evidence.totals.failed}</strong><span>failed</span></div>
    <div><strong>${evidence.totals.skipped}</strong><span>skipped</span></div>
    <div><strong>${evidence.totals.missing}</strong><span>missing</span></div>
  </div>
  <p class="lede">A partial, ambiguous or skipped run is never reported as a full pass. Only a complete plan with every assertion matched and passing is labelled executed and passed.</p>

  <h2>Execution identity</h2>
  <h3>Artifact</h3>
  <p class="hash">SHA-256 ${e(evidence.artifactSha256)}</p>
  <p class="muted">${evidence.artifactBytes} bytes · ${e(evidenceFormatLabels[evidence.format])}</p>
  <h3>Generated test pack</h3>
  <p class="hash">Recomputed pack SHA-256: ${e(evidence.testPackSha256 ?? 'not available')}</p>
  ${evidence.declaredPackSha256 ? `<p class="hash">Declared in artifact: ${e(evidence.declaredPackSha256)}</p>` : '<p class="muted">The artifact declares no test-pack SHA-256; pack identity cannot be proven.</p>'}
  ${pack?.sqlFileName ? `<p class="mono">${e(pack.sqlFileName)}</p>` : '<p class="muted">No generated SQL file was bound to this import.</p>'}
  <p class="lede">A parsed pass requires the declared pack hash to equal the pack generated for the selected project and suite. A SHA-256 hash proves that a file is byte-identical to what was hashed. It does not prove authenticity of the execution environment, who produced the file, or that the SQL was run against any particular database.</p>

  <h2>Execution environment</h2>
  <dl class="meta">
    <div><dt>Supabase CLI</dt><dd>${e(env.supabaseCliVersion ?? 'Not recorded')}</dd></div>
    <div><dt>PostgreSQL</dt><dd>${e(env.postgresVersion ?? 'Not recorded')}</dd></div>
    <div><dt>pgTAP</dt><dd>${e(env.pgtapVersion ?? 'Not recorded')}</dd></div>
    <div><dt>Target (self-declared)</dt><dd>${e(targetClassLabels[env.targetClass])}</dd></div>
  </dl>

  <h2>Assertions</h2>
  ${evidence.assertions.length === 0 ? '<p class="lede">No assertion lines were captured. The artifact is insufficient for scenario-level verification.</p>' : ''}
  ${
    evidence.assertions.length > 0
      ? `<table>
    <thead><tr><th>#</th><th>Result</th><th>Scenario</th><th>Description</th><th>Match</th></tr></thead>
    <tbody>${assertionRows}</tbody>
  </table>`
      : ''
  }

  <h2>Scenario evidence</h2>
  ${
    evidence.records.length > 0
      ? `<table>
    <thead><tr><th>Scenario</th><th>Object</th><th>Identity</th><th>Expected</th><th>Status</th></tr></thead>
    <tbody>${recordRows}</tbody>
  </table>`
      : '<p class="lede">No authored scenarios were available to match at import time.</p>'
  }

  <h2>Failures</h2>
  ${failures.length > 0 ? `<ul class="failures">${failureBlocks}</ul>` : '<p class="lede">No assertion failed in this artifact.</p>'}

  <h2>Missing and unmatched checks</h2>
  <h3>Authored scenarios without an assertion</h3>
  ${missingList}
  <h3>Assertions that could not be attributed</h3>
  ${unmatchedList}

  <h2>Deterministic observations and suggestions</h2>
  <p class="lede">${e(INSIGHT_DISCLAIMER)}</p>
  ${insightList}

  <h2>Artifact warnings</h2>
  ${
    evidence.warnings.length > 0
      ? `<ul class="plain">${evidence.warnings.map((warning) => `<li>${e(warning)}</li>`).join('')}</ul>`
      : '<p class="muted">No parser warnings.</p>'
  }

  <h2>Remediation guidance</h2>
  <ul class="plain">
    <li>If assertions failed, inspect the policies that cover the affected table and operation in your migrations. Treat each failure as a question for investigation, not proof of a vulnerability.</li>
    <li>If assertions are missing or unmatched, regenerate the pack for this suite and re-import complete output. Never edit expected outcomes just to obtain a pass.</li>
    <li>Rerun the pack against a disposable local Supabase stack, then import the new artifact. Compare the artifact hashes.</li>
    <li>Any SQL in the suggestions above is illustrative. It is never executed by RLSpect Studio.</li>
  </ul>

  <h2>Limitations</h2>
  <ul class="plain">
    <li>Evidence covers only the assertions in this generated pack. Untested tables, operations, identities and edge cases remain untested.</li>
    <li>Hashes prove file integrity only. The environment is not independently authenticated.</li>
    <li>The target classification is self-declared text in the artifact, not a verified fact. A passing result requires a self-declared local target and a matching pack hash.</li>
    <li>Demo runs and simulated observations are never used in this report.</li>
    <li>This document is not a security certification, compliance attestation or penetration test.</li>
  </ul>

  <footer class="doc-foot">
    <span>RLSpect Studio · verified execution report generated locally in the browser</span>
    <span>${e(evidence.id)} · ${e(generated)}</span>
  </footer>
</main>
</body>
</html>`;
}
