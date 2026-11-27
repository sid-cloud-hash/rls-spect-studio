import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SEVERITIES = ['info', 'low', 'moderate', 'high', 'critical'];

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function fail(problem) {
  return { ok: false, problem };
}

function advisoryProblem(via, index) {
  const label = `via[${index}]`;
  if (typeof via === 'string') {
    return via.trim() ? null : `${label} is an empty dependency name.`;
  }
  if (!isPlainObject(via)) {
    return `${label} is not a dependency name or advisory object.`;
  }
  if (!Number.isInteger(via.source) || via.source < 0) {
    return `${label} has an invalid advisory source.`;
  }
  if (typeof via.name !== 'string') {
    return `${label} has no name string.`;
  }
  if (typeof via.dependency !== 'string') {
    return `${label} has no dependency string.`;
  }
  if (typeof via.title !== 'string') {
    return `${label} has no title string.`;
  }
  if (typeof via.url !== 'string') {
    return `${label} has no url string.`;
  }
  if (typeof via.range !== 'string') {
    return `${label} has no range string.`;
  }
  if (!SEVERITIES.includes(via.severity)) {
    return `${label} has an unrecognised advisory severity.`;
  }
  if (!isStringArray(via.cwe)) {
    return `${label} has malformed advisory cwe.`;
  }
  if (
    !isPlainObject(via.cvss) ||
    typeof via.cvss.score !== 'number' ||
    !Number.isFinite(via.cvss.score) ||
    !(typeof via.cvss.vectorString === 'string' || via.cvss.vectorString === null)
  ) {
    return `${label} has malformed advisory cvss.`;
  }
  return null;
}

/**
 * Validates one parsed npm audit report against its command exit status.
 * Anything that is not a complete, internally consistent audit document is
 * invalid; an unreadable or unexpected payload is never treated as zero
 * findings.
 */
export function validateAuditReport(value, { exitStatus } = {}) {
  if (!isPlainObject(value)) {
    return fail('the report is not a JSON object.');
  }

  if (Object.prototype.hasOwnProperty.call(value, 'error')) {
    const error = value.error;
    const detail = isPlainObject(error)
      ? [error.code, error.summary].filter((part) => typeof part === 'string' && part).join(' — ')
      : typeof error === 'string'
        ? error
        : '';
    return fail(`the report contains an npm error object${detail ? `: ${detail}` : ''}.`);
  }

  if (!Number.isInteger(exitStatus)) {
    return fail('the audit exit status was not recorded as an integer.');
  }
  if (exitStatus !== 0 && exitStatus !== 1) {
    return fail(`the audit command failed with exit status ${exitStatus}.`);
  }

  if (value.auditReportVersion !== 2) {
    return fail(
      `auditReportVersion is missing or is not the supported integer 2 (found ${JSON.stringify(
        value.auditReportVersion,
      )}).`,
    );
  }

  const metadata = value.metadata;
  if (!isPlainObject(metadata)) {
    return fail('metadata is missing or is not an object.');
  }
  const counts = metadata.vulnerabilities;
  if (!isPlainObject(counts)) {
    return fail('metadata.vulnerabilities is missing or is not an object.');
  }

  const parsed = {
    info: counts.info,
    low: counts.low,
    moderate: counts.moderate,
    high: counts.high,
    critical: counts.critical,
    total: counts.total,
  };
  for (const [severity, count] of Object.entries(parsed)) {
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      return fail(`metadata.vulnerabilities.${severity} is not a non-negative integer.`);
    }
  }

  const severitySum = parsed.info + parsed.low + parsed.moderate + parsed.high + parsed.critical;
  if (parsed.total !== severitySum) {
    return fail(
      `metadata.vulnerabilities.total (${parsed.total}) does not equal the severity sum (${severitySum}).`,
    );
  }

  const details = value.vulnerabilities;
  if (!isPlainObject(details)) {
    return fail('vulnerabilities is missing or is not an object.');
  }
  const findings = Object.entries(details);
  for (const [name, finding] of findings) {
    const label = `vulnerability detail "${name}"`;
    if (!isPlainObject(finding)) {
      return fail(`${label} is not an object.`);
    }
    if (finding.name !== name) {
      return fail(
        `${label} has name ${JSON.stringify(finding.name)}, which does not match its object key.`,
      );
    }
    if (!SEVERITIES.includes(finding.severity)) {
      return fail(`${label} has an unrecognised severity.`);
    }
    if (typeof finding.isDirect !== 'boolean') {
      return fail(`${label} has no boolean isDirect.`);
    }
    if (!Array.isArray(finding.via)) {
      return fail(`${label} has no via array.`);
    }
    for (const [index, via] of finding.via.entries()) {
      const problem = advisoryProblem(via, index);
      if (problem) return fail(`${label} has a malformed via entry: ${problem}`);
    }
    if (typeof finding.range !== 'string') {
      return fail(`${label} has no range string.`);
    }
    if (!isStringArray(finding.nodes)) {
      return fail(`${label} has malformed nodes.`);
    }
    if (!isStringArray(finding.effects)) {
      return fail(`${label} has malformed effects.`);
    }
    const fix = finding.fixAvailable;
    if (
      typeof fix !== 'boolean' &&
      !(
        isPlainObject(fix) &&
        typeof fix.name === 'string' &&
        typeof fix.version === 'string' &&
        typeof fix.isSemVerMajor === 'boolean'
      )
    ) {
      return fail(`${label} has a malformed fixAvailable.`);
    }
  }

  if (findings.length !== parsed.total) {
    return fail(
      `the vulnerability details contain ${findings.length} package${
        findings.length === 1 ? '' : 's'
      } but metadata.vulnerabilities.total is ${parsed.total}.`,
    );
  }

  const computed = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  for (const [, finding] of findings) {
    if (finding.severity === 'info') computed.info += 1;
    else if (finding.severity === 'low') computed.low += 1;
    else if (finding.severity === 'moderate') computed.moderate += 1;
    else if (finding.severity === 'high') computed.high += 1;
    else computed.critical += 1;
  }
  const comparisons = [
    ['info', parsed.info, computed.info],
    ['low', parsed.low, computed.low],
    ['moderate', parsed.moderate, computed.moderate],
    ['high', parsed.high, computed.high],
    ['critical', parsed.critical, computed.critical],
  ];
  const mismatches = comparisons
    .filter(([, reported, actual]) => reported !== actual)
    .map(
      ([severity, reported, actual]) =>
        `"${severity}" (metadata reports ${reported}, details contain ${actual})`,
    );
  if (mismatches.length > 0) {
    return fail(`severity-count mismatch for ${mismatches.join('; ')}.`);
  }

  if (exitStatus === 0 && parsed.total !== 0) {
    return fail(`the audit exited 0 but reports ${parsed.total} vulnerabilities.`);
  }
  if (exitStatus === 1 && parsed.total === 0) {
    return fail('the audit exited 1 but reports no vulnerabilities.');
  }

  return { ok: true, counts: parsed, findings };
}

/** Reads and validates one audit JSON file, keeping file-level errors distinct. */
export function readAuditReport(file, exitStatus) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return fail(`could not be read: ${error.message}`);
  }

  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return fail(`is not valid JSON: ${error.message}`);
  }

  return validateAuditReport(value, { exitStatus });
}

function countLine(counts) {
  return [
    `${counts.info} info`,
    `${counts.low} low`,
    `${counts.moderate} moderate`,
    `${counts.high} high`,
    `${counts.critical} critical`,
  ].join(', ');
}

function findingLines(findings) {
  const lines = [];
  for (const [name, finding] of findings) {
    lines.push(
      `- **${name}** — ${finding.severity}; ${finding.isDirect ? 'direct' : 'transitive'}; ` +
        `range \`${finding.range}\``,
    );
    for (const via of finding.via) {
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
  return lines;
}

function main(argv) {
  if (argv.length !== 4) {
    console.error(
      'Usage: node scripts/dependency-audit-summary.mjs ' +
        'audit-full.json full-exit-status audit-production.json production-exit-status',
    );
    return 2;
  }

  const reports = [
    {
      label: 'Full dependency tree',
      file: argv[0],
      exitStatusText: argv[1],
      exitStatus: Number(argv[1]),
    },
    {
      label: 'Production dependencies only',
      file: argv[2],
      exitStatusText: argv[3],
      exitStatus: Number(argv[3]),
    },
  ];

  let allValid = true;
  const sections = reports.map(({ label, file, exitStatusText, exitStatus }) => {
    const result = readAuditReport(file, exitStatus);
    const lines = [
      `### ${label}`,
      '',
      `- file: \`${file}\``,
      `- audit exit status: ${exitStatusText}`,
      '',
    ];

    if (!result.ok) {
      allValid = false;
      lines.push(`- validation: **FAILED** — \`${file}\` ${result.problem}`, '');
      return lines.join('\n');
    }

    lines.push(
      `- validation: OK — ${
        result.counts.total === 0
          ? 'no known vulnerabilities'
          : `${result.counts.total} vulnerabilit${result.counts.total === 1 ? 'y' : 'ies'} (${countLine(result.counts)})`
      }`,
      '',
    );
    if (result.findings.length === 0) lines.push('No known vulnerabilities.');
    else lines.push(...findingLines(result.findings));
    lines.push('');
    return lines.join('\n');
  });

  console.log('# Dependency audit summary');
  console.log('');
  console.log(
    `Validated ${new Date().toISOString()} from \`npm audit --json\` and \`npm audit --omit=dev --json\`.`,
  );
  console.log('');
  console.log(sections.join('\n'));

  if (!allValid) {
    console.log('**An audit report could not be validated. This is not a clean scan.**');
    return 1;
  }

  console.log(
    '_Report-only: `npm audit` exits 1 when vulnerabilities are present. ' +
      'These findings do not change the result of typecheck, tests, build or pgTAP E2E._',
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
