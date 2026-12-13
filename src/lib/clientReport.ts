import { escapeHtml, pluralize } from './format';
import {
  FINDING_RULE_CODES,
  FINDING_SEVERITY_LABELS,
  FINDING_SEVERITY_ORDER,
  countBySeverity,
  findStaticRisks,
  type StaticFinding,
} from './staticFindings';
import type { ImportedInventory, ImportedTable } from './types';

/**
 * A client-facing static RLS review: scope, findings by severity with plain-English
 * fixes, the tables reviewed and the limits of a static read. Pure: the same input
 * always produces the same HTML, so the committed sample report can be checked for drift.
 */
export interface ClientReportInput {
  inventory: ImportedInventory;
  clientName: string;
  preparedBy: string;
  /** Calendar date shown on the report, YYYY-MM-DD. */
  reportDate: string;
  /** Extra line shown on the cover, e.g. that the client is fictional. */
  note?: string;
}

const e = escapeHtml;

function oneLine(value: string, max = 120): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? `${collapsed.slice(0, max - 1)}…` : collapsed;
}

export function clientReportFileName(clientName: string, reportDate: string): string {
  const slug =
    clientName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'client';
  return `rlspect-${slug}-rls-review-${reportDate.replace(/[^0-9-]/g, '')}.html`;
}

function rlsLabel(table: ImportedTable): string {
  if (table.rls === 'enabled') return table.forced ? 'Enabled (forced)' : 'Enabled';
  if (table.rls === 'disabled') return 'Disabled';
  return 'Not enabled';
}

function findingHtml(finding: StaticFinding): string {
  const where = finding.location
    ? `${finding.location.file}, line ${finding.location.line}`
    : 'Not declared in the supplied files';
  const sql = finding.suggestionSql
    ? `<p class="label">Suggested SQL (review before running)</p><pre>${e(finding.suggestionSql)}</pre>`
    : '';
  return `<article class="finding finding--${finding.severity}">
  <header>
    <span class="sev sev--${finding.severity}">${e(FINDING_SEVERITY_LABELS[finding.severity])}</span>
    <span class="code">${e(finding.id)} · ${e(FINDING_RULE_CODES[finding.rule])}</span>
  </header>
  <h3>${e(finding.title)}</h3>
  <dl class="facts">
    <div><dt>Table</dt><dd class="mono">${e(finding.table)}</dd></div>
    <div><dt>Policy</dt><dd>${finding.policy ? e(finding.policy) : '—'}</dd></div>
    <div><dt>Where</dt><dd class="mono">${e(where)}</dd></div>
  </dl>
  <p class="label">Why it matters</p>
  <p>${e(finding.risk)}</p>
  <p class="label">How to fix</p>
  <p>${e(finding.fix)}</p>
  ${sql}
</article>`;
}

export function buildClientReportDocument({
  inventory,
  clientName,
  preparedBy,
  reportDate,
  note,
}: ClientReportInput): string {
  const findings = findStaticRisks(inventory);
  const counts = countBySeverity(findings);
  const client = clientName.trim() || 'Client';
  const author = preparedBy.trim() || 'RLSpect Studio user';
  const tablesDefined = inventory.tables.filter((table) => table.definedInFiles);

  const summaryLine =
    findings.length === 0
      ? 'The static rules found nothing to flag in the supplied files. That is not proof that the policies are correct; see the limits below.'
      : `${pluralize(findings.length, 'finding')} across ${pluralize(tablesDefined.length, 'table')}: ${FINDING_SEVERITY_ORDER.map(
          (severity) => `${counts[severity]} ${FINDING_SEVERITY_LABELS[severity].toLowerCase()}`,
        ).join(', ')}.`;

  const priorities = findings
    .filter((finding) => finding.severity === 'high')
    .map((finding) => `<li><strong>${e(finding.id)}</strong> ${e(finding.title)}</li>`)
    .join('\n');

  const findingSections = FINDING_SEVERITY_ORDER.map((severity) => {
    const group = findings.filter((finding) => finding.severity === severity);
    if (group.length === 0) return '';
    return `<section>
  <h2>${e(FINDING_SEVERITY_LABELS[severity])} severity</h2>
  ${group.map(findingHtml).join('\n')}
</section>`;
  }).join('\n');

  const tableRows = inventory.tables
    .map((table) => {
      const tableFindings = findings.filter((finding) => finding.table === table.displayName).length;
      return `<tr>
    <td class="mono">${e(table.displayName)}</td>
    <td>${e(rlsLabel(table))}</td>
    <td>${table.policies.length}</td>
    <td>${tableFindings}</td>
    <td>${table.definedInFiles ? 'Yes' : 'No, only referenced'}</td>
  </tr>`;
    })
    .join('\n');

  const files = inventory.files
    .map((file) => `<li class="mono">${e(file.name)} (${pluralize(file.statements, 'statement')})</li>`)
    .join('\n');

  const warnings =
    inventory.warnings.length > 0
      ? `<p>The parser left ${pluralize(inventory.warnings.length, 'note')} on statements it could not fully read:</p>
<ul class="warnings">${inventory.warnings
          .slice(0, 20)
          .map((warning) => `<li>${e(oneLine(warning, 200))}</li>`)
          .join('\n')}</ul>`
      : '<p>Every statement in scope was read without parser warnings.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${e(client)} · Supabase RLS review</title>
<style>
  :root { color-scheme: light; --ink: #17221d; --muted: #5b655d; --line: #d8d2c2; --paper: #fbf8f1; --accent: #216c57; --high: #a3342a; --medium: #9a6a12; --low: #3f5f8a; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e8e2d4; color: var(--ink); font: 14px/1.6 "Segoe UI", system-ui, sans-serif; }
  .page { max-width: 880px; margin: 32px auto; background: var(--paper); padding: 48px 52px; border: 1px solid var(--line); }
  .brand { font: 600 12px/1.3 "Segoe UI", sans-serif; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); }
  h1 { font: 400 38px/1.1 Georgia, "Times New Roman", serif; margin: 14px 0 6px; letter-spacing: -.01em; }
  h2 { font: 400 23px/1.2 Georgia, serif; margin: 36px 0 10px; border-bottom: 1px solid var(--line); padding-bottom: 6px; }
  h3 { font-size: 16px; margin: 6px 0 10px; }
  .sub { color: var(--muted); margin: 0 0 22px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 20px; border-top: 2px solid var(--ink); border-bottom: 1px solid var(--line); padding: 14px 0; margin: 0 0 20px; }
  .meta div { display: grid; gap: 2px; }
  dt { font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
  dd { margin: 0; font-weight: 600; }
  .note { border-left: 3px solid var(--accent); background: #eef5f1; padding: 10px 14px; font-size: 13px; }
  .counts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 16px 0; }
  .count { border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; }
  .count strong { display: block; font: 400 34px/1 Georgia, serif; }
  .count--high strong { color: var(--high); } .count--medium strong { color: var(--medium); } .count--low strong { color: var(--low); }
  .count span { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
  .finding { border: 1px solid var(--line); border-left: 4px solid var(--low); border-radius: 6px; padding: 16px 18px; margin: 14px 0; background: #fff; break-inside: avoid; }
  .finding--high { border-left-color: var(--high); } .finding--medium { border-left-color: var(--medium); }
  .finding header { display: flex; justify-content: space-between; align-items: center; }
  .sev { font-size: 10px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; padding: 3px 9px; border-radius: 999px; color: #fff; background: var(--low); }
  .sev--high { background: var(--high); } .sev--medium { background: var(--medium); }
  .code { font: 12px ui-monospace, "Cascadia Mono", Consolas, monospace; color: var(--muted); }
  .facts { display: grid; grid-template-columns: 1fr 1.3fr 1.6fr; gap: 8px 16px; margin: 0 0 8px; }
  .facts dd { font-weight: 500; font-size: 13px; }
  .label { font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin: 12px 0 2px; font-weight: 600; }
  .finding p { margin: 0 0 4px; }
  pre { background: #17221d; color: #e8f1ec; padding: 10px 12px; border-radius: 4px; font: 12px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; word-break: break-word; }
  .mono { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 12.5px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--ink); padding: 6px 8px; }
  td { border-bottom: 1px solid var(--line); padding: 7px 8px; vertical-align: top; }
  ul { padding-left: 20px; } .warnings li { font-size: 12.5px; color: var(--muted); }
  footer { margin-top: 36px; border-top: 1px solid var(--line); padding-top: 12px; color: var(--muted); font-size: 12px; }
  @media print { body { background: #fff; } .page { margin: 0; border: 0; padding: 0; max-width: none; } }
  @media (max-width: 640px) { .page { padding: 28px 20px; margin: 0; } .meta, .facts, .counts { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<main class="page">
  <p class="brand">Supabase Row Level Security review</p>
  <h1>${e(client)}</h1>
  <p class="sub">Static review of the database migration files supplied by the client.</p>
  <dl class="meta">
    <div><dt>Prepared by</dt><dd>${e(author)}</dd></div>
    <div><dt>Date</dt><dd>${e(reportDate)}</dd></div>
    <div><dt>Files reviewed</dt><dd>${pluralize(inventory.files.length, 'file')}, ${pluralize(inventory.stats.totalStatements, 'statement')}</dd></div>
  </dl>
  ${note ? `<p class="note">${e(note)}</p>` : ''}

  <h2>Summary</h2>
  <p>${e(summaryLine)}</p>
  <div class="counts">
    ${FINDING_SEVERITY_ORDER.map(
      (severity) =>
        `<div class="count count--${severity}"><strong>${counts[severity]}</strong><span>${e(FINDING_SEVERITY_LABELS[severity])}</span></div>`,
    ).join('\n    ')}
  </div>
  ${priorities ? `<p><strong>Fix first:</strong></p>\n  <ol>${priorities}</ol>` : ''}

  <h2>Scope and method</h2>
  <p>The review read these SQL files as text with RLSpect Studio, in the order given:</p>
  <ul>${files}</ul>
  <p>No database was contacted, no SQL was executed and no credentials were used. Each table's row level security state and every policy were rebuilt from the files, then checked against the rules listed under each finding (codes RLS-001 to RLS-007).</p>

  ${findingSections}

  <h2>Tables reviewed</h2>
  <table>
    <thead><tr><th>Table</th><th>RLS</th><th>Policies</th><th>Findings</th><th>Defined in files</th></tr></thead>
    <tbody>
${tableRows}
    </tbody>
  </table>

  <h2>Limits of this review</h2>
  <ul>
    <li>It covers only what the supplied files declare. Policies or settings changed in the Supabase dashboard, or in files not supplied, are not visible.</li>
    <li>Table grants, storage bucket policies, views and SECURITY DEFINER functions are outside the rules in this report.</li>
    <li>A finding is a reason to review a policy, not proof that data was exposed. No finding does not mean the policies are correct.</li>
    <li>Policies were not run against a database. To test them, generate RLSpect's pgTAP pack and run it on a local, disposable Supabase stack.</li>
  </ul>
  ${warnings}

  <footer>Generated with RLSpect Studio from static migration files. This report is not a certification.</footer>
</main>
</body>
</html>
`;
}
