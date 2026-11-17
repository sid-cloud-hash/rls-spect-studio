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

  const metadata = value.metadata;
  if (!isPlainObject(metadata)) {
    return fail('metadata is missing or is not an object.');
  }
  const counts = metadata.vulnerabilities;
  if (!isPlainObject(counts)) {
    return fail('metadata.vulnerabilities is missing or is not an object.');
  }

  const parsed = {};
  for (const severity of [...SEVERITIES, 'total']) {
    const count = counts[severity];
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      return fail(`metadata.vulnerabilities.${severity} is not a non-negative integer.`);
    }
    parsed[severity] = count;
  }

  const severitySum = SEVERITIES.reduce((sum, severity) => sum + parsed[severity], 0);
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
    if (!SEVERITIES.includes(finding.severity)) {
      return fail(`${label} has an unrecognised severity.`);
    }
    if (!Array.isArray(finding.via)) {
      return fail(`${label} has no via array.`);
    }
    if (!finding.via.every((via) => typeof via === 'string' || isPlainObject(via))) {
      return fail(`${label} has a malformed via entry.`);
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
      !(isPlainObject(fix) && typeof fix.name === 'string' && typeof fix.version === 'string')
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
  return SEVERITIES.map((severity) => `${counts[severity]} ${severity}`).join(', ');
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
        '<audit-full.json> <full-exit-status> <audit-production.json> <production-exit-status>',
    );
    return 2;
  }

  const labels = ['Full dependency tree', 'Production dependencies only'];
  const reports = [0, 2].map((index) => ({
    label: labels[index / 2],
    file: argv[index],
    exitStatusText: argv[index + 1],
    exitStatus: Number(argv[index + 1]),
  }));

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
