import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
const labels = ['Full dependency tree', 'Production dependencies only'];
let unreadable = false;

if (files.length === 0) {
  console.error('Usage: node scripts/dependency-audit-summary.mjs <audit-full.json> <audit-production.json>');
  process.exit(2);
}

const sections = files.map((file, index) => {
  const label = labels[index] ?? file;
  let report;
  try {
    report = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    unreadable = true;
    return `### ${label}\n\nCould not read \`${file}\`: ${error.message}\n`;
  }

  const counts = report.metadata?.vulnerabilities ?? {};
  const findings = Object.entries(report.vulnerabilities ?? {});
  const lines = [
    `### ${label}`,
    '',
    `${counts.critical ?? 0} critical, ${counts.high ?? 0} high, ${counts.moderate ?? 0} moderate, ` +
      `${counts.low ?? 0} low, ${counts.info ?? 0} info (${counts.total ?? findings.length} total)`,
    '',
  ];

  if (findings.length === 0) lines.push('No known vulnerabilities.');
  for (const [name, finding] of findings) {
    lines.push(
      `- **${name}** — ${finding.severity}; ${finding.isDirect ? 'direct' : 'transitive'}; ` +
        `range \`${finding.range}\``,
    );
    for (const via of finding.via ?? []) {
      if (typeof via === 'string') lines.push(`  - via dependency \`${via}\``);
      else lines.push(`  - ${via.title ?? 'advisory'} (${via.url ?? 'no advisory url'})`);
    }
    const fix = finding.fixAvailable;
    if (fix === false) {
      lines.push('  - fix: none available');
    } else if (fix && typeof fix === 'object') {
      lines.push(
        `  - fix: \`${fix.name}@${fix.version}\`${fix.isSemVerMajor ? ' (breaking major)' : ''}`,
      );
    } else {
      lines.push(`  - fix: ${String(fix)}`);
    }
  }
  lines.push('');
  return lines.join('\n');
});

console.log('# Dependency audit summary');
console.log('');
console.log(
  `Generated ${new Date().toISOString()} from \`npm audit --json\` and \`npm audit --omit=dev --json\`.`,
);
console.log('');
console.log(sections.join('\n'));
console.log(
  '_Report-only: `npm audit` exits 1 when vulnerabilities are present. ' +
    'These findings do not change the result of typecheck, tests, build or pgTAP E2E._',
);

process.exit(unreadable ? 1 : 0);
