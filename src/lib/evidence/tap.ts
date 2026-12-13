import type {
  EvidenceAssertion,
  EvidenceAssertionResult,
  EvidenceFormat,
  EvidenceTargetClass,
} from '../types';

export interface TapSummary {
  files: number | null;
  tests: number | null;
  result: 'pass' | 'fail' | null;
  failedSubtests: string | null;
}

export type TapIntegrityCode =
  | 'result-fail'
  | 'contradictory-summary'
  | 'dubious-result'
  | 'failed-subtests'
  | 'repeated-plan'
  | 'conflicting-plan'
  | 'summary-plan-mismatch'
  | 'assertion-number-unnumbered'
  | 'assertion-number-duplicate'
  | 'assertion-number-mixed'
  | 'assertion-number-out-of-order'
  | 'assertion-number-out-of-range'
  | 'assertion-number-missing'
  | 'conflicting-target'
  | 'conflicting-pack-hash'
  | 'hosted-target'
  | 'bail-out';

export interface TapIntegrityIssue {
  code: TapIntegrityCode;
  message: string;
}

export interface ParsedTap {
  format: EvidenceFormat;
  plan: number | null;
  assertions: EvidenceAssertion[];
  bailOut: string | null;
  summary: TapSummary;
  integrity: TapIntegrityIssue[];
  hostedHint: boolean;
  environment: {
    supabaseCliVersion: string | null;
    postgresVersion: string | null;
    pgtapVersion: string | null;
    executedAt: string | null;
    target: string | null;
    declaredPackSha256: string | null;
    declaredArtifactSha256: string | null;
  };
  warnings: string[];
  errors: string[];
  ignoredLines: number;
}

const MAX_ASSERTIONS = 2000;
const SHA256_RE = /^[a-f0-9]{64}$/i;

const ASSERTION_RE = /^(not ok|ok)\b\s*(\d+)?\s*(?:-\s*)?(.*)$/i;
const PLAN_RE = /^1\.\.(\d+)\s*(?:#\s*(?:skip|todo)\b.*)?$/i;
const BAIL_RE = /^bail out!\s*(.*)$/i;
const FILE_RESULT_RE = /^(.*\.(?:sql|test|tap|pg))\s+\.\.\s+(ok|dubious.*)$/i;
const SUMMARY_FILES_RE = /^files=(\d+),\s*tests=(\d+)/i;
const SUMMARY_RESULT_RE = /^result:\s*(pass|fail)/i;
const FAILED_SUBTESTS_RE = /^failed\s+(\d+)\/(\d+)\s+subtests/i;

// A Map, not an object, so a TAP key such as "constructor" can't resolve to a prototype member.
const META_KEYS = new Map<string, MetaKey>([
  ['supabase-cli', 'supabaseCliVersion'],
  ['supabase', 'supabaseCliVersion'],
  ['postgres', 'postgresVersion'],
  ['postgresql', 'postgresVersion'],
  ['pgtap', 'pgtapVersion'],
  ['executed-at', 'executedAt'],
  ['executed', 'executedAt'],
  ['target', 'target'],
  ['test-pack-sha256', 'declaredPackSha256'],
  ['pack-sha256', 'declaredPackSha256'],
  ['artifact-sha256', 'declaredArtifactSha256'],
]);

type MetaKey =
  | 'supabaseCliVersion'
  | 'postgresVersion'
  | 'pgtapVersion'
  | 'executedAt'
  | 'target'
  | 'declaredPackSha256'
  | 'declaredArtifactSha256';

const META_RE = /^#\s*([a-z][a-z0-9 _-]{0,40}?)\s*:\s*(.+)$/i;
const DIAG_RE = /^#\s*(have|want)\s*:\s*(.*)$/i;

function clean(value: string, limit = 400): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

function metaKey(raw: string): MetaKey | null {
  const key = raw.trim().toLowerCase().replace(/\s+/g, '-');
  const known = META_KEYS.get(key);
  if (known) return known;
  if (key === 'supabase-cli-version') return 'supabaseCliVersion';
  if (key === 'postgres-version' || key === 'postgresql-version') return 'postgresVersion';
  if (key === 'pgtap-version') return 'pgtapVersion';
  if (key === 'executed-at' || key === 'executed_at' || key === 'timestamp') return 'executedAt';
  return null;
}

// Hosted terms win so a mixed declaration (`remote prod db.localhost`) never reads as local.
const HOSTED_TARGET_RE = /\b(?:hosted|remote|production|prod)\b|supabase\.(?:co|in)\b/i;
const LOCAL_TARGET_RE = /(?<![\w.-])(?:local|localhost|disposable|127\.0\.0\.1)(?![\w.])/i;

function targetClassFrom(target: string | null): EvidenceTargetClass {
  if (!target) return 'unstated';
  if (HOSTED_TARGET_RE.test(target)) return 'self-declared-hosted';
  if (LOCAL_TARGET_RE.test(target)) return 'self-declared-local';
  return 'unstated';
}

function isIgnorable(line: string): boolean {
  if (line === '') return true;
  if (/^(TAP version|Time:|psql:|NOTICE:|WARNING:|DETAIL:|HINT:|CONTEXT:)/i.test(line)) {
    return true;
  }
  if (/^(BEGIN|COMMIT|ROLLBACK|SET|RESET|DO|CREATE|ALTER|GRANT|REVOKE|INSERT|UPDATE|DELETE)\b/i.test(line)) {
    return true;
  }
  if (/^select \*?$/i.test(line)) return true;
  if (/^(All tests successful|Files=|Result:|Failed\s+\d+\/\d+\s+subtests)/i.test(line)) {
    return true;
  }
  return false;
}

const DIRECTIVE_RE = /\s*(SKIP|TODO)\b/iy;

/**
 * Finds ` # SKIP` / ` # TODO` with a linear scan; the former `\s+#…$` regex was
 * quadratic on long whitespace runs.
 */
function parseDirective(
  text: string,
): { description: string; directive: 'skip' | 'todo' | null; directiveNote: string } {
  for (let hash = text.indexOf('#'); hash !== -1; hash = text.indexOf('#', hash + 1)) {
    if (hash === 0 || !/\s/.test(text[hash - 1])) continue;
    DIRECTIVE_RE.lastIndex = hash + 1;
    const match = DIRECTIVE_RE.exec(text);
    if (!match) continue;
    return {
      description: clean(text.slice(0, hash)),
      directive: match[1].toLowerCase() as 'skip' | 'todo',
      directiveNote: clean(text.slice(DIRECTIVE_RE.lastIndex), 200),
    };
  }
  return { description: clean(text), directive: null, directiveNote: '' };
}

/**
 * Parses TAP assertion lines plus the subset of pg_prove summary output that
 * `supabase test db` prints. It never invents assertions: a summary-only run
 * yields zero assertions and is later classified as incomplete.
 */
export function parseTap(text: string): ParsedTap {
  const warnings: string[] = [];
  const errors: string[] = [];
  const integrity: TapIntegrityIssue[] = [];
  const assertions: EvidenceAssertion[] = [];
  const environment: ParsedTap['environment'] = {
    supabaseCliVersion: null,
    postgresVersion: null,
    pgtapVersion: null,
    executedAt: null,
    target: null,
    declaredPackSha256: null,
    declaredArtifactSha256: null,
  };
  const summary: TapSummary = {
    files: null,
    tests: null,
    result: null,
    failedSubtests: null,
  };

  const issue = (code: TapIntegrityCode, message: string) => {
    integrity.push({ code, message });
    warnings.push(message);
  };

  const recordSummaryResult = (next: 'pass' | 'fail') => {
    if (summary.result === null) {
      summary.result = next;
      return;
    }
    if (summary.result === next) return;
    // Pessimistic and sticky: a later PASS never erases an earlier FAIL.
    if (next === 'fail') summary.result = 'fail';
    issue(
      'contradictory-summary',
      'The artifact reports both passing and failing summaries. Contradictory summaries can never pass.',
    );
  };

  let plan: number | null = null;
  let planSeen = false;
  let bailOut: string | null = null;
  let lastAssertion: EvidenceAssertion | null = null;
  let ignoredLines = 0;
  let sawTapLine = false;
  let hostedHint = false;

  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    // `.` stops at \r/\u2028/\u2029; a stray one would make the `…(.*)$` patterns backtrack.
    const line = rawLine.replace(/[\r\u2028\u2029]/g, ' ').trim();
    if (line === '') continue;

    if (/supabase\.(co|in)\b|db\.[a-z0-9-]+\.supabase\./i.test(line)) hostedHint = true;

    const bail = BAIL_RE.exec(line);
    if (bail) {
      bailOut = clean(bail[1], 300) || 'Bail out! (no reason given)';
      issue('bail-out', `Bail out: ${bailOut}`);
      continue;
    }

    const planMatch = PLAN_RE.exec(line);
    if (planMatch) {
      sawTapLine = true;
      const declared = Number(planMatch[1]);
      if (planSeen && plan !== declared) {
        issue(
          'conflicting-plan',
          `Two conflicting plans were found (${plan} and ${declared}). The evidence is incomplete.`,
        );
      } else if (planSeen) {
        issue('repeated-plan', 'The plan appears more than once in the output.');
      }
      plan = declared;
      planSeen = true;
      continue;
    }

    if (/^TAP version\s+\d+/i.test(line)) {
      sawTapLine = true;
      continue;
    }

    const assertion = ASSERTION_RE.exec(line);
    if (assertion) {
      sawTapLine = true;
      if (assertions.length >= MAX_ASSERTIONS) {
        errors.push(`The artifact contains more than ${MAX_ASSERTIONS} assertions.`);
        break;
      }
      const ok = assertion[1].toLowerCase() === 'ok';
      // The directive group is optional, so exec() leaves it undefined when absent.
      const directive = assertion[3] as string | undefined;
      const parsed = parseDirective(directive ?? '');
      let result: EvidenceAssertionResult = ok ? 'pass' : 'fail';
      if (parsed.directive === 'skip') result = 'skip';
      if (parsed.directive === 'todo') result = 'unknown';
      const item: EvidenceAssertion = {
        number: assertion[2] ? Number(assertion[2]) : null,
        description:
          parsed.description + (parsed.directiveNote ? ` (${parsed.directiveNote})` : ''),
        result,
        directive: parsed.directive,
        scenarioId: null,
        match: 'unlisted',
        have: null,
        want: null,
      };
      assertions.push(item);
      lastAssertion = item;
      continue;
    }

    const fileResult = FILE_RESULT_RE.exec(line);
    if (fileResult) {
      summary.files = summary.files ?? 0;
      const ok = fileResult[2].toLowerCase() === 'ok';
      if (ok) {
        recordSummaryResult('pass');
      } else {
        recordSummaryResult('fail');
        issue(
          'dubious-result',
          'A test file reported a dubious (non-passing) result. It cannot be overridden by a later success summary.',
        );
      }
      continue;
    }

    const filesSummary = SUMMARY_FILES_RE.exec(line);
    if (filesSummary) {
      const tests = Number(filesSummary[2]);
      if (summary.tests !== null && summary.tests !== tests) {
        issue(
          'contradictory-summary',
          `The pg_prove summary reports conflicting test counts (${summary.tests} and ${tests}).`,
        );
      }
      summary.files = Number(filesSummary[1]);
      summary.tests = tests;
      continue;
    }

    const resultSummary = SUMMARY_RESULT_RE.exec(line);
    if (resultSummary) {
      const result = resultSummary[1].toLowerCase() as 'pass' | 'fail';
      recordSummaryResult(result);
      if (result === 'fail') {
        issue('result-fail', 'The pg_prove summary reports Result: FAIL.');
      }
      continue;
    }

    const failedSubtests = FAILED_SUBTESTS_RE.exec(line);
    if (failedSubtests) {
      summary.failedSubtests = `${failedSubtests[1]}/${failedSubtests[2]}`;
      recordSummaryResult('fail');
      issue(
        'failed-subtests',
        `The pg_prove summary reports failed ${summary.failedSubtests} subtests.`,
      );
      continue;
    }

    if (/^All tests successful\.?$/i.test(line)) {
      recordSummaryResult('pass');
      continue;
    }

    const diag = DIAG_RE.exec(line);
    if (diag && lastAssertion) {
      const value = clean(diag[2], 300);
      if (diag[1].toLowerCase() === 'have') lastAssertion.have = value;
      else lastAssertion.want = value;
      continue;
    }

    const meta = META_RE.exec(line);
    if (meta) {
      const key = metaKey(meta[1]);
      if (key) {
        const value = clean(meta[2], 200);
        if (key === 'declaredPackSha256' || key === 'declaredArtifactSha256') {
          if (!SHA256_RE.test(value)) {
            warnings.push(`Ignored a malformed ${meta[1].trim()} header (not a SHA-256 hex).`);
          } else {
            const normalized = value.toLowerCase();
            if (environment[key] === null) {
              environment[key] = normalized;
            } else if (environment[key] !== normalized) {
              issue(
                'conflicting-pack-hash',
                'The artifact declares conflicting pack or artifact SHA-256 headers. Conflicting declarations can never pass.',
              );
            }
          }
        } else if (key === 'target') {
          if (environment.target === null) {
            environment.target = value;
          } else if (environment.target !== value) {
            issue(
              'conflicting-target',
              'The artifact declares conflicting execution targets. Conflicting target metadata can never pass.',
            );
          }
        } else {
          environment[key] = value;
        }
        continue;
      }
    }

    if (isIgnorable(line)) continue;
    ignoredLines += 1;
  }

  if (summary.tests !== null && plan !== null && summary.tests !== plan) {
    issue(
      'summary-plan-mismatch',
      `The pg_prove summary reports ${summary.tests} tests but the TAP plan declares ${plan}.`,
    );
  }

  // pg_prove's Tests= count is summary metadata, never a TAP plan. Without an
  // explicit "1..N" line the run stays incomplete even when every assertion
  // passed and the summary count happens to agree.
  if (!planSeen && summary.tests !== null) {
    warnings.push(
      `The pg_prove summary reports ${summary.tests} tests, but no explicit TAP plan was found. A summary count is metadata and cannot stand in for a plan, so the run is incomplete.`,
    );
  }

  const numbered = assertions.filter((assertion) => assertion.number !== null);
  if (assertions.length > 0 && numbered.length === 0) {
    issue(
      'assertion-number-unnumbered',
      'No assertion carries an explicit number. Unnumbered evidence can never pass.',
    );
  }
  if (numbered.length > 0 && numbered.length !== assertions.length) {
    issue(
      'assertion-number-mixed',
      'Some assertions are numbered and others are not. Assertion numbering is not trustworthy.',
    );
  }
  if (assertions.length > 0 && numbered.length === assertions.length) {
    const numbers = assertions.map((assertion) => assertion.number as number);
    if (new Set(numbers).size !== numbers.length) {
      issue(
        'assertion-number-duplicate',
        'Assertion numbers repeat. Assertion numbering is not trustworthy.',
      );
    }
    if (plan !== null && numbers.some((number) => number < 1 || number > plan)) {
      issue(
        'assertion-number-out-of-range',
        `An assertion number falls outside the plan of ${plan}. Assertion numbering is not trustworthy.`,
      );
    }
    if (new Set(numbers).size === numbers.length) {
      const ordered = numbers.every((number, index) => number === index + 1);
      if (!ordered) {
        const sorted = [...numbers].sort((a, b) => a - b);
        const contiguous = sorted.every((number, index) => number === index + 1);
        issue(
          contiguous ? 'assertion-number-out-of-order' : 'assertion-number-missing',
          contiguous
            ? 'Assertion numbers are out of order. Assertion numbering is not trustworthy.'
            : 'Assertion numbers skip values inside the plan. Assertion numbering is not trustworthy.',
        );
      }
    }
  }

  if (hostedHint) {
    issue(
      'hosted-target',
      'The artifact mentions a hosted Supabase endpoint. Evidence should come from a disposable local stack, and a local target header cannot override this hint.',
    );
  }

  const format: EvidenceFormat =
    assertions.length > 0 || planSeen ? 'tap' : summary.result !== null ? 'pg-prove' : 'tap';

  if (!sawTapLine && summary.result === null && summary.tests === null) {
    errors.push(
      'No TAP assertion, TAP plan or pg_prove summary was found. This file does not look like execution output.',
    );
  }

  if (assertions.length === 0 && summary.result !== null) {
    warnings.push(
      'Only file-level pg_prove output was found. Assertions cannot be attributed to scenarios, so the run is incomplete.',
    );
  }

  if (assertions.length === 0 && plan !== null && plan > 0) {
    warnings.push(`The plan declares ${plan} assertions but none were captured.`);
  }

  if (ignoredLines > 0) {
    warnings.push(`${ignoredLines} unrecognised line${ignoredLines === 1 ? '' : 's'} were ignored.`);
  }

  return {
    format,
    plan,
    assertions,
    bailOut,
    summary,
    integrity,
    hostedHint,
    environment,
    warnings,
    errors,
    ignoredLines,
  };
}

export function targetClassFromText(parsed: ParsedTap): EvidenceTargetClass {
  // A hosted endpoint hint is never overridden by a local target header.
  if (parsed.hostedHint) return 'self-declared-hosted';
  if (parsed.environment.target) {
    const declared = targetClassFrom(parsed.environment.target);
    if (declared !== 'unstated') return declared;
  }
  return 'unstated';
}

/**
 * Single definition of a complete, fully numbered TAP run: a positive plan
 * that exactly equals the captured assertions, numbered 1..plan in order.
 * Ingestion and persisted-pass revalidation both use it so their rules cannot
 * drift apart.
 */
export function tapCompletenessProblem(parsed: ParsedTap): string | null {
  if (parsed.plan === null) return 'the TAP plan is missing.';
  if (!Number.isInteger(parsed.plan) || parsed.plan < 1) {
    return 'the TAP plan is not a positive integer.';
  }
  if (parsed.assertions.length !== parsed.plan) {
    return `the artifact contains ${parsed.assertions.length} assertion${
      parsed.assertions.length === 1 ? '' : 's'
    } but the TAP plan declares ${parsed.plan}.`;
  }
  if (parsed.assertions.some((assertion, index) => assertion.number !== index + 1)) {
    return `assertion numbering is not the complete ordered sequence 1..${parsed.plan}.`;
  }
  return null;
}
