import {
  FINDING_RULE_CODES,
  FINDING_SEVERITY_LABELS,
  FINDING_SEVERITY_ORDER,
  countBySeverity,
  findStaticRisks,
  type FindingSeverity,
  type StaticFinding,
} from './staticFindings';
import { parseMigrationFiles } from './sqlImport';
import type { MigrationFileInput } from './types';

/**
 * The GitHub check: the same static review as the app, turned into workflow annotations,
 * a job summary and a pass/fail decision. Pure; the action entry point does the file I/O.
 */

export type FailOn = FindingSeverity | 'none';

export interface CiCheckOptions {
  failOn: FailOn;
  /** Folder the files were read from, as the workflow sees it, so annotations land on the file. */
  directory: string;
}

export interface CiCheckResult {
  failed: boolean;
  errors: string[];
  findings: StaticFinding[];
  counts: Record<FindingSeverity, number>;
  /** GitHub workflow commands (::error and friends), one per finding. */
  annotations: string[];
  /** Markdown for the job summary. */
  summary: string;
}

const FAIL_ON: readonly FailOn[] = ['high', 'medium', 'low', 'none'];

export function parseFailOn(value: string): FailOn | null {
  const normalized = value.trim().toLowerCase();
  return FAIL_ON.find((item) => item === normalized) ?? null;
}

const LEVEL: Record<FindingSeverity, 'error' | 'warning' | 'notice'> = {
  high: 'error',
  medium: 'warning',
  low: 'notice',
};

/** Escapes a workflow command message (GitHub's documented %, CR, LF encoding). */
function commandData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/** Escapes a workflow command property, which also cannot hold ':' or ','. */
function commandProperty(value: string): string {
  return commandData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/** Makes repo-controlled text (table, policy and file names) inert in a Markdown table cell. */
function cell(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '&#124;')
    .replace(/`/g, '&#96;')
    .replace(/[\r\n]+/g, ' ');
}

/** A workflow ::error command for a problem that is not tied to a line. */
export function errorCommand(message: string): string {
  return `::error title=RLSpect::${commandData(message)}`;
}

function joinPath(directory: string, file: string): string {
  const base = directory.replace(/\\/g, '/');
  return base === '' || base === '.' ? file : `${base.endsWith('/') ? base : `${base}/`}${file}`;
}

function annotation(finding: StaticFinding, directory: string): string {
  const code = FINDING_RULE_CODES[finding.rule];
  const properties = [`title=${commandProperty(`${code} ${FINDING_SEVERITY_LABELS[finding.severity]}: ${finding.table}`)}`];
  if (finding.location) {
    properties.unshift(
      `file=${commandProperty(joinPath(directory, finding.location.file))}`,
      `line=${finding.location.line}`,
    );
  }
  const message = `${finding.title}. ${finding.risk} Fix: ${finding.fix}`;
  return `::${LEVEL[finding.severity]} ${properties.join(',')}::${commandData(message)}`;
}

function failsAt(severity: FindingSeverity, failOn: FailOn): boolean {
  return failOn !== 'none' && FINDING_SEVERITY_ORDER.indexOf(severity) <= FINDING_SEVERITY_ORDER.indexOf(failOn);
}

function summaryMarkdown(
  findings: StaticFinding[],
  counts: Record<FindingSeverity, number>,
  options: CiCheckOptions,
  fileCount: number,
  failed: boolean,
): string {
  const lines = [
    '## RLSpect RLS check',
    '',
    `${failed ? 'Failed' : 'Passed'}: ${findings.length} finding${findings.length === 1 ? '' : 's'} in ${fileCount} migration file${fileCount === 1 ? '' : 's'} (fails on: ${options.failOn}).`,
    '',
    '| High | Medium | Low |',
    '| --- | --- | --- |',
    `| ${counts.high} | ${counts.medium} | ${counts.low} |`,
  ];
  if (findings.length > 0) {
    lines.push('', '| Severity | Rule | Table | Policy | Where | Finding |', '| --- | --- | --- | --- | --- | --- |');
    for (const finding of findings) {
      const where = finding.location ? `${finding.location.file}:${finding.location.line}` : '';
      lines.push(
        `| ${FINDING_SEVERITY_LABELS[finding.severity]} | ${FINDING_RULE_CODES[finding.rule]} | ${cell(finding.table)} | ${cell(finding.policy ?? '')} | ${cell(where)} | ${cell(finding.title)} |`,
      );
    }
  }
  lines.push(
    '',
    'RLSpect reads the SQL in these files only. Policies made in the dashboard or in files outside this folder are not seen, and a pass is not proof that the database is safe.',
    '',
  );
  return lines.join('\n');
}

export function runCiCheck(files: MigrationFileInput[], options: CiCheckOptions): CiCheckResult {
  const { inventory, errors } = parseMigrationFiles(files);
  const counts: Record<FindingSeverity, number> = { high: 0, medium: 0, low: 0 };
  if (!inventory || errors.length > 0) {
    const summary = [
      '## RLSpect RLS check',
      '',
      'Failed: the migration files could not be read.',
      '',
      ...errors.map((error) => `- ${cell(error)}`),
      '',
    ].join('\n');
    return { failed: true, errors, findings: [], counts, annotations: errors.map(errorCommand), summary };
  }
  const findings = findStaticRisks(inventory);
  const found = countBySeverity(findings);
  const failed = findings.some((finding) => failsAt(finding.severity, options.failOn));
  return {
    failed,
    errors: [],
    findings,
    counts: found,
    annotations: findings.map((finding) => annotation(finding, options.directory)),
    summary: summaryMarkdown(findings, found, options, files.length, failed),
  };
}
