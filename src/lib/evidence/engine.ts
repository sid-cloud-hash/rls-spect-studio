import type {
  EvidenceAssertion,
  EvidenceEnvironment,
  EvidenceMatch,
  EvidenceScenarioRecord,
  EvidenceScenarioStatus,
  EvidenceTotals,
  ExecutionEvidence,
  ExecutionStatus,
  Project,
  Scenario,
  Suite,
} from '../types';
import type { TestPackResult } from '../pgtap';
import { parseTap, targetClassFromText, type ParsedTap } from './tap';

export const EVIDENCE_LIMITS = {
  maxBytes: 1_500_000,
  maxAssertions: 2000,
  rawExcerptChars: 4000,
  rawStoreChars: 32_000,
  fileNameChars: 160,
} as const;

const ALLOWED_EXTENSIONS = ['.tap', '.txt', '.log', '.out', '.json', '.test', '.prove'];
const SHA256_RE = /^[a-f0-9]{64}$/i;
const SCENARIO_ID_RE = /\bScenario\s+([A-Za-z][A-Za-z0-9_.-]{0,63})\s*:/;

export class EvidenceRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvidenceRejectedError';
  }
}

export const executionStatusLabels: Record<ExecutionStatus, string> = {
  passed: 'Executed · passed',
  failed: 'Executed · failures',
  incomplete: 'Incomplete evidence',
  invalid: 'Invalid evidence',
};

export const evidenceFormatLabels: Record<ExecutionEvidence['format'], string> = {
  tap: 'TAP',
  'pg-prove': 'pg_prove summary',
  json: 'RLSpect JSON',
};

export const assertionResultLabels: Record<EvidenceAssertion['result'], string> = {
  pass: 'pass',
  fail: 'fail',
  skip: 'skipped',
  unknown: 'unknown',
};

export const matchLabels: Record<EvidenceMatch, string> = {
  matched: 'Matched',
  unlisted: 'No scenario id',
  'unknown-id': 'Unknown scenario id',
  ambiguous: 'Ambiguous',
};

export const scenarioStatusLabels: Record<EvidenceScenarioStatus, string> = {
  passed: 'passed',
  failed: 'failed',
  skipped: 'skipped',
  unknown: 'unknown',
  missing: 'missing',
};

export function sha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return Promise.reject(
      new EvidenceRejectedError('SHA-256 is unavailable in this browser context. Use https or localhost.'),
    );
  }
  const source = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const bytes = new Uint8Array(source.length);
  bytes.set(source);
  return subtle.digest('SHA-256', bytes.buffer).then((digest) =>
    Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join(''),
  );
}

function hasBinaryBytes(text: string): boolean {
  if (text.includes('\u0000')) return true;
  const sample = text.slice(0, 4000);
  let control = 0;
  for (let index = 0; index < sample.length; index += 1) {
    const code = sample.charCodeAt(index);
    if (code < 9 || (code > 13 && code < 32)) control += 1;
  }
  return sample.length > 0 && control / sample.length > 0.05;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, EVIDENCE_LIMITS.fileNameChars);
}

function extensionOf(fileName: string): string {
  const lower = fileName.toLowerCase();
  const index = lower.lastIndexOf('.');
  return index === -1 ? '' : lower.slice(index);
}

function scenarioIdFromDescription(description: string): string | null {
  const match = SCENARIO_ID_RE.exec(description);
  return match ? match[1] : null;
}

export interface MatchOutcome {
  assertions: EvidenceAssertion[];
  records: EvidenceScenarioRecord[];
  warnings: string[];
  unknownIds: string[];
  ambiguousIds: string[];
  unlisted: number;
  missing: number;
  duplicateNumbers: number[];
}

/**
 * Matches parsed assertions to authored scenarios strictly by the scenario id
 * embedded in the assertion description. Anything ambiguous stays ambiguous:
 * no assertion is ever assigned by table/operation heuristics.
 */
export function matchAssertions(
  assertions: EvidenceAssertion[],
  scenarios: Scenario[],
): MatchOutcome {
  const warnings: string[] = [];
  const scenarioIds = new Set(scenarios.map((scenario) => scenario.id));
  const idCounts = new Map<string, number>();
  for (const assertion of assertions) {
    const id = scenarioIdFromDescription(assertion.description);
    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }

  const numberCounts = new Map<number, number>();
  for (const assertion of assertions) {
    if (assertion.number === null) continue;
    numberCounts.set(assertion.number, (numberCounts.get(assertion.number) ?? 0) + 1);
  }
  const duplicateNumbers = Array.from(numberCounts)
    .filter(([, count]) => count > 1)
    .map(([number]) => number)
    .sort((a, b) => a - b);
  if (duplicateNumbers.length > 0) {
    warnings.push(
      `Duplicate assertion number${duplicateNumbers.length === 1 ? '' : 's'} ${duplicateNumbers.join(', ')}. Assertion numbering is not trustworthy.`,
    );
  }

  const unknownIds = new Set<string>();
  const ambiguousIds = new Set<string>();
  let unlisted = 0;

  const annotated = assertions.map((assertion) => {
    const id = scenarioIdFromDescription(assertion.description);
    let match: EvidenceMatch;
    if (!id) {
      match = 'unlisted';
      unlisted += 1;
    } else if (!scenarioIds.has(id)) {
      match = 'unknown-id';
      unknownIds.add(id);
    } else if ((idCounts.get(id) ?? 0) > 1) {
      match = 'ambiguous';
      ambiguousIds.add(id);
    } else {
      match = 'matched';
    }
    return { ...assertion, scenarioId: id, match };
  });

  if (unknownIds.size > 0) {
    warnings.push(
      `Unknown scenario id${unknownIds.size === 1 ? '' : 's'} in the output: ${Array.from(unknownIds).slice(0, 5).join(', ')}. The artifact may belong to a different suite or pack.`,
    );
  }
  if (ambiguousIds.size > 0) {
    warnings.push(
      `Scenario id${ambiguousIds.size === 1 ? '' : 's'} appear${ambiguousIds.size === 1 ? 's' : ''} in more than one assertion: ${Array.from(ambiguousIds).slice(0, 5).join(', ')}. Manual review is required.`,
    );
  }
  if (unlisted > 0) {
    warnings.push(
      `${unlisted} assertion${unlisted === 1 ? '' : 's'} carry no “Scenario <id>:” tag and cannot be attributed.`,
    );
  }

  const records: EvidenceScenarioRecord[] = scenarios.map((scenario) => {
    const candidates = annotated.filter(
      (assertion) => assertion.scenarioId === scenario.id && assertion.match !== 'unlisted',
    );
    if (candidates.length === 0) {
      return {
        scenarioId: scenario.id,
        table: scenario.table,
        operation: scenario.operation,
        identityId: scenario.identityId,
        expected: scenario.expected,
        assertionNumber: null,
        assertionResult: null,
        match: 'matched',
        status: 'missing',
      };
    }
    if (candidates.length > 1) {
      return {
        scenarioId: scenario.id,
        table: scenario.table,
        operation: scenario.operation,
        identityId: scenario.identityId,
        expected: scenario.expected,
        assertionNumber: null,
        assertionResult: null,
        match: 'ambiguous',
        status: 'unknown',
      };
    }
    const candidate = candidates[0];
    const status: EvidenceScenarioStatus =
      candidate.result === 'pass'
        ? 'passed'
        : candidate.result === 'fail'
          ? 'failed'
          : candidate.result === 'skip'
            ? 'skipped'
            : 'unknown';
    return {
      scenarioId: scenario.id,
      table: scenario.table,
      operation: scenario.operation,
      identityId: scenario.identityId,
      expected: scenario.expected,
      assertionNumber: candidate.number,
      assertionResult: candidate.result,
      match: candidate.match,
      status,
    };
  });

  const missing = records.filter((record) => record.status === 'missing').length;
  if (missing > 0) {
    warnings.push(
      `${missing} authored scenario${missing === 1 ? '' : 's'} have no assertion in this artifact. A partial run is never a full pass.`,
    );
  }

  return {
    assertions: annotated,
    records,
    warnings,
    unknownIds: Array.from(unknownIds),
    ambiguousIds: Array.from(ambiguousIds),
    unlisted,
    missing,
    duplicateNumbers,
  };
}

function totalsFor(plan: number | null, assertions: EvidenceAssertion[], missing: number): EvidenceTotals {
  const count = (result: EvidenceAssertion['result']) =>
    assertions.filter((assertion) => assertion.result === result).length;
  return {
    total: plan ?? assertions.length,
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
    unknown: count('unknown'),
    missing,
  };
}

export interface ClassifyInput {
  parsed: ParsedTap;
  match: MatchOutcome;
  declaredArtifactMatches: boolean;
  declaredPackMismatch: boolean;
  errors: string[];
  forceIncomplete?: boolean;
}

/**
 * Status is deliberately pessimistic. Only a complete, fully matched run with
 * zero failures, skips, unknowns and missing assertions can be `passed`.
 */
export function classifyExecution(input: ClassifyInput): ExecutionStatus {
  const { parsed, match, declaredArtifactMatches, declaredPackMismatch, errors, forceIncomplete } =
    input;
  if (errors.length > 0 || !declaredArtifactMatches) return 'invalid';
  if (forceIncomplete) return 'incomplete';
  if (parsed.bailOut) return 'incomplete';
  if (parsed.plan === null) return 'incomplete';
  if (parsed.assertions.length < parsed.plan) return 'incomplete';
  if (declaredPackMismatch) return 'incomplete';
  if (match.unknownIds.length > 0 || match.ambiguousIds.length > 0) return 'incomplete';
  if (match.unlisted > 0 || match.missing > 0) return 'incomplete';
  if (match.duplicateNumbers.length > 0) return 'incomplete';
  const skipped = parsed.assertions.filter((assertion) => assertion.result === 'skip').length;
  const unknown = parsed.assertions.filter((assertion) => assertion.result === 'unknown').length;
  if (skipped > 0 || unknown > 0) return 'incomplete';
  if (parsed.assertions.filter((assertion) => assertion.result === 'fail').length > 0) {
    return 'failed';
  }
  if (parsed.assertions.length !== parsed.plan) return 'incomplete';
  return parsed.plan === parsed.assertions.length ? 'passed' : 'incomplete';
}

export interface IngestInput {
  fileName: string;
  text: string;
  now?: Date;
  pack: TestPackResult | null;
  project: Project | null;
  suite: Suite | null;
  scenarios: Scenario[];
}

interface EmbeddedJson {
  rawTap: string | null;
  declaredArtifactSha256: string | null;
  declaredPackSha256: string | null;
  environment: EvidenceEnvironment | null;
  executedAt: string | null;
  sourceFileName: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readJsonEvidence(text: string): EmbeddedJson {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new EvidenceRejectedError('This .json file is not valid JSON.');
  }
  if (!isRecord(value) || value.format !== 'rls-spect-evidence/v1') {
    throw new EvidenceRejectedError(
      'JSON evidence must be an RLSpect Studio evidence export (format “rls-spect-evidence/v1”).',
    );
  }
  const source = isRecord(value.source) ? value.source : {};
  const environment = isRecord(value.environment) ? value.environment : null;
  const rawTap = typeof value.rawTap === 'string' ? value.rawTap : null;
  const declaredArtifactSha256 =
    typeof source.sha256 === 'string' && SHA256_RE.test(source.sha256)
      ? source.sha256.toLowerCase()
      : null;
  const pack = isRecord(value.pack) ? value.pack : null;
  const declaredPackSha256 =
    pack && typeof pack.sha256 === 'string' && SHA256_RE.test(pack.sha256)
      ? pack.sha256.toLowerCase()
      : null;
  return {
    rawTap,
    declaredArtifactSha256,
    declaredPackSha256,
    environment: environment
      ? {
          supabaseCliVersion:
            typeof environment.supabaseCliVersion === 'string'
              ? environment.supabaseCliVersion
              : null,
          postgresVersion:
            typeof environment.postgresVersion === 'string' ? environment.postgresVersion : null,
          pgtapVersion: typeof environment.pgtapVersion === 'string' ? environment.pgtapVersion : null,
          targetClass:
            environment.targetClass === 'self-declared-local' ||
            environment.targetClass === 'self-declared-hosted' ||
            environment.targetClass === 'unstated'
              ? environment.targetClass
              : 'unstated',
        }
      : null,
    executedAt: typeof value.executedAt === 'string' ? value.executedAt : null,
    sourceFileName: typeof source.fileName === 'string' ? source.fileName : null,
  };
}

/**
 * Ingests one locally selected artifact. Text is processed in memory only;
 * nothing is executed, fetched or uploaded.
 */
export async function ingestEvidence(input: IngestInput): Promise<ExecutionEvidence> {
  const now = input.now ?? new Date();
  const fileName = sanitizeFileName(input.fileName || 'execution-output.txt');
  if (!fileName) throw new EvidenceRejectedError('The file name is empty.');

  const extension = extensionOf(fileName);
  const isJson = extension === '.json';
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    throw new EvidenceRejectedError(
      `“${extension || 'no extension'}” is not a supported evidence file. Use ${ALLOWED_EXTENSIONS.join(', ')}.`,
    );
  }

  const bytes = new TextEncoder().encode(input.text).length;
  if (bytes === 0) throw new EvidenceRejectedError('The selected file is empty.');
  if (bytes > EVIDENCE_LIMITS.maxBytes) {
    throw new EvidenceRejectedError(
      `The file is ${(bytes / 1024).toFixed(1)} KB. Evidence imports are limited to ${
        EVIDENCE_LIMITS.maxBytes / 1024
      } KB.`,
    );
  }
  if (hasBinaryBytes(input.text)) {
    throw new EvidenceRejectedError('The selected file looks binary. Import plain-text TAP output.');
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  let artifactSha256 = await sha256Hex(input.text);
  let parsed: ParsedTap;
  let declaredPackSha256: string | null = null;
  let declaredArtifactMatches = true;
  let forceIncomplete = false;
  let environmentOverride: EvidenceEnvironment | null = null;
  let executedAtOverride: string | null = null;
  let rawTapText = input.text;

  if (isJson) {
    const embedded = readJsonEvidence(input.text);
    if (embedded.rawTap === null) {
      warnings.push(
        'This JSON record contains no raw TAP output, so its assertions and hash cannot be re-verified. Manual review is required.',
      );
      forceIncomplete = true;
      parsed = parseTap('');
      parsed.errors = [];
    } else {
      rawTapText = embedded.rawTap;
      const rawHash = await sha256Hex(embedded.rawTap);
      if (embedded.declaredArtifactSha256 && rawHash !== embedded.declaredArtifactSha256) {
        declaredArtifactMatches = false;
        errors.push(
          'The embedded artifact SHA-256 does not match the embedded raw TAP. The file may have been modified.',
        );
      }
      artifactSha256 = rawHash;
      parsed = parseTap(embedded.rawTap);
    }
    declaredPackSha256 = embedded.declaredPackSha256;
    environmentOverride = embedded.environment;
    executedAtOverride = embedded.executedAt;
  } else {
    parsed = parseTap(input.text);
    declaredPackSha256 = parsed.environment.declaredPackSha256;
    if (
      parsed.environment.declaredArtifactSha256 &&
      parsed.environment.declaredArtifactSha256 !== artifactSha256
    ) {
      declaredArtifactMatches = false;
      errors.push(
        'The artifact declares a SHA-256 that does not match this file. The artifact may have been modified.',
      );
    }
  }

  errors.push(...parsed.errors);
  warnings.push(...parsed.warnings);

  if (parsed.assertions.length > EVIDENCE_LIMITS.maxAssertions) {
    throw new EvidenceRejectedError(
      `The artifact contains more than ${EVIDENCE_LIMITS.maxAssertions} assertions.`,
    );
  }

  const match = matchAssertions(parsed.assertions, input.scenarios);
  warnings.push(...match.warnings);

  const testPackSha256 = input.pack?.sqlFile
    ? await sha256Hex(input.pack.sqlFile.contents)
    : null;
  const declaredPackMismatch = Boolean(
    declaredPackSha256 && testPackSha256 && declaredPackSha256 !== testPackSha256,
  );
  if (declaredPackMismatch) {
    warnings.push(
      'The artifact names a different test-pack SHA-256 than the currently generated pack. Matching by scenario id may not reflect the pack that ran.',
    );
  }
  if (!testPackSha256) {
    warnings.push(
      'No generated SQL pack is available for comparison, so pack identity cannot be checked.',
    );
  }
  if (input.scenarios.length === 0) {
    warnings.push('The selected suite has no authored scenarios to match against.');
  }
  if (parsed.plan !== null && parsed.assertions.length > parsed.plan) {
    warnings.push(
      `The artifact contains ${parsed.assertions.length} assertions but the plan declares ${parsed.plan}.`,
    );
  }

  const environment: EvidenceEnvironment = environmentOverride ?? {
    supabaseCliVersion: parsed.environment.supabaseCliVersion,
    postgresVersion: parsed.environment.postgresVersion,
    pgtapVersion: parsed.environment.pgtapVersion,
    targetClass: targetClassFromText(parsed),
  };
  if (environment.targetClass === 'self-declared-hosted') {
    warnings.push(
      'The artifact self-declares a hosted target. This workbench only accepts local-stack evidence as verification.',
    );
    forceIncomplete = true;
  }

  const status = classifyExecution({
    parsed,
    match,
    declaredArtifactMatches,
    declaredPackMismatch,
    errors,
    forceIncomplete,
  });

  const totals = totalsFor(parsed.plan, match.assertions, match.missing);
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 17);
  const id = `EVD-${stamp}-${artifactSha256.slice(0, 6)}`;

  return {
    id,
    createdAt: now.toISOString(),
    sourceFileName: fileName,
    format: isJson ? 'json' : parsed.format,
    artifactSha256,
    artifactBytes: bytes,
    testPackSha256,
    declaredPackSha256,
    packIdentity:
      input.project && input.suite
        ? {
            projectId: input.project.id,
            projectName: input.project.name,
            suiteId: input.suite.id,
            suiteName: input.suite.name,
            sqlFileName: input.pack?.sqlFile?.name ?? null,
          }
        : null,
    environment,
    executedAt: executedAtOverride ?? parsed.environment.executedAt,
    plan: parsed.plan,
    assertions: match.assertions,
    records: match.records,
    totals,
    status,
    warnings: Array.from(new Set(warnings)),
    errors,
    rawExcerpt: rawTapText.slice(0, EVIDENCE_LIMITS.rawExcerptChars),
    rawTap:
      rawTapText.length <= EVIDENCE_LIMITS.rawStoreChars ? rawTapText : null,
    rawComplete: rawTapText.length <= EVIDENCE_LIMITS.rawStoreChars,
  };
}

export interface EvidenceJsonOptions {
  exportedAt?: Date;
}

/**
 * Machine-readable evidence export. It embeds raw TAP when it was small enough
 * to keep, so a re-import can verify the declared artifact hash.
 */
export function buildEvidenceJson(
  evidence: ExecutionEvidence,
  options: EvidenceJsonOptions = {},
): string {
  const exportedAt = (options.exportedAt ?? new Date()).toISOString();
  return JSON.stringify(
    {
      format: 'rls-spect-evidence/v1',
      exportedAt,
      disclaimer:
        'SHA-256 hashes prove file integrity only. They do not prove who ran the tests, where they ran, or that any database is secure.',
      source: {
        fileName: evidence.sourceFileName,
        sha256: evidence.artifactSha256,
        bytes: evidence.artifactBytes,
        rawIncluded: evidence.rawTap !== null,
      },
      pack: {
        sha256: evidence.testPackSha256,
        declaredSha256: evidence.declaredPackSha256,
        identity: evidence.packIdentity,
      },
      environment: evidence.environment,
      executedAt: evidence.executedAt,
      execution: {
        id: evidence.id,
        status: evidence.status,
        plan: evidence.plan,
        totals: evidence.totals,
        assertions: evidence.assertions,
        records: evidence.records,
        warnings: evidence.warnings,
        errors: evidence.errors,
      },
      ...(evidence.rawTap !== null ? { rawTap: evidence.rawTap } : {}),
    },
    null,
    2,
  );
}
