import {
  IDENTITY_KINDS,
  createInitialState,
  DEFAULT_SETTINGS,
} from '../data/fixtures';
import {
  DEMO_RUN_PROVENANCE,
  DEMO_SIMULATION_PROVENANCE,
  DEMO_FIXTURE_PROVENANCE,
  PRIVILEGED_OBSERVATION_PROVENANCE,
} from './engine';
import { classifyResult } from './classify';
import { matchAssertions } from './evidence/engine';
import { parseTap, tapCompletenessProblem, targetClassFromText } from './evidence/tap';
import type {
  DemoState,
  EvidenceAssertion,
  EvidenceAssertionResult,
  EvidenceEnvironment,
  EvidenceFormat,
  EvidenceMatch,
  EvidenceScenarioRecord,
  EvidenceScenarioStatus,
  EvidenceTargetClass,
  EvidenceTier,
  EvidenceTotals,
  ExecutionEvidence,
  ExecutionStatus,
  ExpectedResult,
  IdentityKind,
  ImportedInventory,
  ImportedPolicyCommand,
  ImportedPolicyEvent,
  ImportedPolicyMode,
  ImportedRlsState,
  ImportedStatement,
  ImportedTable,
  ImportedView,
  ObservationProvenance,
  ObservationSource,
  ObservedResult,
  Operation,
  Outcome,
  Project,
  Run,
  Scenario,
  ScenarioResult,
  Settings,
  Suite,
  TableColumn,
  TableDefinition,
} from './types';

export const CURRENT_STATE_VERSION = 3;

/** localStorage key for persisted state (index.html's inline theme script repeats it). */
export const STORAGE_KEY = 'rls-spect-studio:v1';

const OPERATIONS: Operation[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const OBSERVATIONS: ObservedResult[] = ['allow', 'deny', 'unknown', 'not-run', 'privileged'];
const EVIDENCE: EvidenceTier[] = ['strong', 'partial', 'none'];
const OUTCOMES: Outcome[] = ['pass', 'fail', 'review', 'not-tested', 'privileged'];
const SOURCES: ObservationSource[] = ['demo-simulation', 'demo-fixture', 'imported', 'observed'];
const THEMES: Settings['theme'][] = ['ink', 'paper', 'system'];
const MOTIONS: Settings['motion'][] = ['full', 'reduced'];
const DENSITIES: Settings['density'][] = ['comfortable', 'compact'];
const EVIDENCE_FORMATS: EvidenceFormat[] = ['tap', 'pg-prove', 'json'];
const EXECUTION_STATUSES: ExecutionStatus[] = ['passed', 'failed', 'incomplete', 'invalid'];
const ASSERTION_RESULTS: EvidenceAssertionResult[] = ['pass', 'fail', 'skip', 'unknown'];
const MATCHES: EvidenceMatch[] = ['matched', 'unlisted', 'unknown-id', 'ambiguous'];
const SCENARIO_STATUSES: EvidenceScenarioStatus[] = [
  'passed',
  'failed',
  'skipped',
  'unknown',
  'missing',
];
const TARGET_CLASSES: EvidenceTargetClass[] = [
  'self-declared-local',
  'self-declared-hosted',
  'unstated',
];

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function includes<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

function asString(value: unknown, fallback = ''): string {
  return isString(value) ? value : fallback;
}

export function observationProvenanceFor(
  actual: ObservedResult,
  origin: Scenario['origin'],
  identityId: string,
): ObservationProvenance {
  if (actual === 'privileged' || IDENTITY_KINDS[identityId] === 'privileged') {
    return PRIVILEGED_OBSERVATION_PROVENANCE;
  }
  return origin === 'fixture' ? DEMO_FIXTURE_PROVENANCE : DEMO_SIMULATION_PROVENANCE;
}

function normalizeProvenance(
  value: unknown,
  actual: ObservedResult,
  origin: Scenario['origin'],
  identityId: string,
): ObservationProvenance {
  if (isRecord(value) && includes(SOURCES, value.source) && typeof value.simulated === 'boolean') {
    return {
      source: value.source,
      simulated: value.simulated,
      description: asString(value.description),
    };
  }
  return observationProvenanceFor(actual, origin, identityId);
}

const PROJECT_TEMPLATES: Project['template'][] = [
  'commerce',
  'editorial',
  'customer',
  'content',
  'blank',
  'imported',
];
const RLS_STATES: ImportedRlsState[] = ['enabled', 'disabled', 'not-found'];
const POLICY_COMMANDS: ImportedPolicyCommand[] = ['ALL', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const POLICY_MODES: ImportedPolicyMode[] = ['PERMISSIVE', 'RESTRICTIVE'];
const POLICY_ACTIONS: ImportedPolicyEvent['action'][] = ['created', 'altered', 'renamed', 'dropped'];
const STATEMENT_STATUSES: ImportedStatement['status'][] = ['parsed', 'warning', 'unsupported'];

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isListOf(value: unknown, check: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.every(check);
}

function isLocation(value: unknown): boolean {
  return isRecord(value) && isString(value.file) && isNumber(value.line) && isNumber(value.statement);
}

function isImportedColumn(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isString(value.type) &&
    typeof value.nullable === 'boolean' &&
    typeof value.hasDefault === 'boolean' &&
    typeof value.generated === 'boolean'
  );
}

function isImportedPolicy(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.schema) &&
    isString(value.table) &&
    isString(value.name) &&
    includes(POLICY_COMMANDS, value.command) &&
    includes(POLICY_MODES, value.mode) &&
    isStringList(value.roles) &&
    (value.using === null || isString(value.using)) &&
    (value.withCheck === null || isString(value.withCheck)) &&
    typeof value.expressionsTruncated === 'boolean' &&
    isLocation(value.location)
  );
}

function isImportedTable(value: unknown): value is ImportedTable {
  return (
    isRecord(value) &&
    isString(value.schema) &&
    isString(value.name) &&
    isString(value.displayName) &&
    isListOf(value.columns, isImportedColumn) &&
    typeof value.columnsComplete === 'boolean' &&
    isStringList(value.primaryKey) &&
    isListOf(
      value.foreignKeys,
      (key) =>
        isRecord(key) &&
        isStringList(key.columns) &&
        isString(key.referencedSchema) &&
        isString(key.referencedTable) &&
        isStringList(key.referencedColumns),
    ) &&
    includes(RLS_STATES, value.rls) &&
    isListOf(value.rlsLocations, isLocation) &&
    (value.forced === undefined || typeof value.forced === 'boolean') &&
    typeof value.definedInFiles === 'boolean' &&
    isListOf(value.policies, isImportedPolicy) &&
    isListOf(value.locations, isLocation)
  );
}

function isImportedView(value: unknown): value is ImportedView {
  return (
    isRecord(value) &&
    isString(value.schema) &&
    isString(value.name) &&
    isString(value.displayName) &&
    typeof value.materialized === 'boolean' &&
    typeof value.securityInvoker === 'boolean' &&
    isStringList(value.sources) &&
    isLocation(value.location)
  );
}

/**
 * A malformed inventory table is dropped whole, never partially repaired:
 * silently losing one (e.g. restrictive) policy could turn a generated deny
 * into a false pass. A malformed inventory envelope drops the inventory, so
 * the project asks for a re-import instead of feeding bad data to the pack.
 */
function normalizeInventory(value: unknown): ImportedInventory | null {
  if (!isRecord(value) || value.version !== 2 || !isString(value.importedAt)) return null;
  const stats = value.stats;
  if (
    !isRecord(stats) ||
    !['totalStatements', 'parsed', 'needsReview', 'tables', 'policies', 'incompleteTables'].every(
      (key) => isNumber(stats[key]),
    )
  ) {
    return null;
  }
  const filesOk = isListOf(
    value.files,
    (file) => isRecord(file) && isString(file.name) && isNumber(file.size) && isNumber(file.statements),
  );
  const eventsOk = isListOf(
    value.policyEvents,
    (event) =>
      isRecord(event) &&
      includes(POLICY_ACTIONS, event.action) &&
      isString(event.policyName) &&
      isString(event.schema) &&
      isString(event.table) &&
      isString(event.note) &&
      isLocation(event.location),
  );
  const statementsOk = isListOf(
    value.statements,
    (statement) =>
      isRecord(statement) &&
      isLocation(statement.location) &&
      isString(statement.kind) &&
      includes(STATEMENT_STATUSES, statement.status) &&
      isString(statement.summary),
  );
  if (!filesOk || !eventsOk || !statementsOk || !isStringList(value.warnings)) return null;
  if (!Array.isArray(value.tables)) return null;
  const inventory = value as unknown as ImportedInventory;
  return {
    version: 2,
    importedAt: value.importedAt,
    files: inventory.files,
    tables: value.tables.filter(isImportedTable),
    ...(Array.isArray(value.views) ? { views: value.views.filter(isImportedView) } : {}),
    policyEvents: inventory.policyEvents,
    statements: inventory.statements,
    warnings: inventory.warnings,
    stats: inventory.stats,
  };
}

function normalizeTable(value: unknown): TableDefinition | null {
  if (!isRecord(value) || !isString(value.name)) return null;
  const columns = Array.isArray(value.columns)
    ? value.columns.filter(
        (column): column is TableColumn =>
          isRecord(column) && isString(column.name) && isString(column.type),
      )
    : [];
  const table: TableDefinition = {
    name: value.name,
    columns: columns.map((column) => ({ name: column.name, type: column.type })),
    policyCount: isNumber(value.policyCount) ? value.policyCount : 0,
    // Unknown RLS state is never shown as enabled.
    rlsEnabled: value.rlsEnabled === true,
  };
  if (isString(value.note)) table.note = value.note;
  if (isString(value.schema)) table.schema = value.schema;
  if (includes(RLS_STATES, value.rlsState)) table.rlsState = value.rlsState;
  if (typeof value.columnsComplete === 'boolean') table.columnsComplete = value.columnsComplete;
  if (isStringList(value.primaryKey)) table.primaryKey = [...value.primaryKey];
  return table;
}

function normalizeProject(value: unknown): Project | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name)) return null;
  const project: Project = {
    id: value.id,
    name: value.name,
    schema: asString(value.schema),
    description: asString(value.description),
    template: includes(PROJECT_TEMPLATES, value.template) ? value.template : 'blank',
    tables: Array.isArray(value.tables)
      ? value.tables.map(normalizeTable).filter((table): table is TableDefinition => table !== null)
      : [],
    createdAt: asString(value.createdAt),
  };
  const inventory = normalizeInventory(value.importedInventory);
  if (inventory) project.importedInventory = inventory;
  return project;
}

function normalizeSuite(value: unknown, projectIds: Set<string>): Suite | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.projectId)) return null;
  if (!isString(value.name) || !projectIds.has(value.projectId)) return null;
  return {
    id: value.id,
    projectId: value.projectId,
    name: value.name,
    description: asString(value.description),
    createdAt: asString(value.createdAt),
  };
}

function normalizeScenario(value: unknown, suiteIds: Set<string>): Scenario | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.suiteId)) return null;
  if (!isString(value.projectId) || !isString(value.table)) return null;
  if (!includes(OPERATIONS, value.operation) || !includes(OBSERVATIONS, value.actual)) return null;
  if (!includes(EVIDENCE, value.evidence) || !isString(value.identityId)) return null;
  if (!includes(['allow', 'deny'] as const, value.expected) || !suiteIds.has(value.suiteId)) {
    return null;
  }
  const origin: Scenario['origin'] = value.origin === 'fixture' ? 'fixture' : 'created';
  return {
    id: value.id,
    projectId: value.projectId,
    suiteId: value.suiteId,
    table: value.table,
    operation: value.operation,
    identityId: value.identityId,
    expected: value.expected as ExpectedResult,
    actual: value.actual,
    evidence: value.evidence,
    rationale: asString(value.rationale),
    evidenceNotes: asString(value.evidenceNotes),
    origin,
    createdAt: asString(value.createdAt),
    flagged: value.flagged === true,
    observation: normalizeProvenance(value.observation, value.actual, origin, value.identityId),
  };
}

function normalizeResult(value: unknown): ScenarioResult | null {
  if (!isRecord(value) || !isString(value.scenarioId) || !isString(value.table)) return null;
  if (!includes(OPERATIONS, value.operation) || !isString(value.identityId)) return null;
  if (!includes(['allow', 'deny'] as const, value.expected)) return null;
  if (!includes(OBSERVATIONS, value.actual) || !includes(EVIDENCE, value.evidence)) return null;
  const identityKind: IdentityKind = IDENTITY_KINDS[value.identityId] ?? 'authenticated';
  const base = {
    scenarioId: value.scenarioId,
    table: value.table,
    operation: value.operation,
    identityId: value.identityId,
    expected: value.expected as ExpectedResult,
    actual: value.actual,
    evidence: value.evidence,
    rationale: asString(value.rationale),
    evidenceNotes: asString(value.evidenceNotes),
    flagged: value.flagged === true,
  };
  const outcome = includes(OUTCOMES, value.outcome)
    ? value.outcome
    : classifyResult({ ...base, outcome: 'review', provenance: DEMO_SIMULATION_PROVENANCE }, identityKind);
  return {
    ...base,
    outcome,
    provenance: normalizeProvenance(value.provenance, value.actual, 'created', value.identityId),
  };
}

function normalizeRun(value: unknown): Run | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.projectId)) return null;
  if (!isString(value.suiteId) || !Array.isArray(value.results)) return null;
  const results = value.results
    .map(normalizeResult)
    .filter((result): result is ScenarioResult => result !== null);
  if (results.length === 0) return null;
  return {
    id: value.id,
    projectId: value.projectId,
    suiteId: value.suiteId,
    status: value.status === 'running' ? 'running' : 'complete',
    startedAt: asString(value.startedAt),
    results,
    note: asString(value.note),
    executionMode: 'demo-simulation',
    provenance: isRecord(value.provenance) && isString(value.provenance.description)
      ? (value.provenance as unknown as Run['provenance'])
      : DEMO_RUN_PROVENANCE,
  };
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown, limit = 25): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isString).slice(0, limit).map((item) => item.slice(0, 400));
}

/** Version strings come from imported files; keep them short so storage stays small. */
const MAX_ENVIRONMENT_FIELD = 200;

function normalizeEnvironment(value: unknown): EvidenceEnvironment {
  const candidate = isRecord(value) ? value : {};
  return {
    supabaseCliVersion: isString(candidate.supabaseCliVersion)
      ? candidate.supabaseCliVersion.slice(0, MAX_ENVIRONMENT_FIELD)
      : null,
    postgresVersion: isString(candidate.postgresVersion)
      ? candidate.postgresVersion.slice(0, MAX_ENVIRONMENT_FIELD)
      : null,
    pgtapVersion: isString(candidate.pgtapVersion)
      ? candidate.pgtapVersion.slice(0, MAX_ENVIRONMENT_FIELD)
      : null,
    targetClass: includes(TARGET_CLASSES, candidate.targetClass)
      ? candidate.targetClass
      : 'unstated',
  };
}

function normalizeAssertion(value: unknown): EvidenceAssertion | null {
  if (!isRecord(value) || !isString(value.description)) return null;
  if (!includes(ASSERTION_RESULTS, value.result) || !includes(MATCHES, value.match)) return null;
  return {
    number: asNumber(value.number),
    description: value.description.slice(0, 600),
    result: value.result,
    directive: value.directive === 'skip' || value.directive === 'todo' ? value.directive : null,
    scenarioId: isString(value.scenarioId) ? value.scenarioId.slice(0, 120) : null,
    match: value.match,
    have: isString(value.have) ? value.have.slice(0, 600) : null,
    want: isString(value.want) ? value.want.slice(0, 600) : null,
  };
}

function normalizeRecord(value: unknown): EvidenceScenarioRecord | null {
  if (!isRecord(value) || !isString(value.scenarioId) || !isString(value.identityId)) return null;
  if (!isString(value.table) || !includes(OPERATIONS, value.operation)) return null;
  if (!includes(['allow', 'deny'] as const, value.expected)) return null;
  if (!includes(SCENARIO_STATUSES, value.status) || !includes(MATCHES, value.match)) return null;
  return {
    scenarioId: value.scenarioId,
    table: value.table,
    operation: value.operation,
    identityId: value.identityId,
    expected: value.expected as ExpectedResult,
    assertionNumber: asNumber(value.assertionNumber),
    assertionResult: includes(ASSERTION_RESULTS, value.assertionResult)
      ? value.assertionResult
      : null,
    match: value.match,
    status: value.status,
  };
}

function assertionShape(assertion: EvidenceAssertion): string {
  return [
    assertion.number,
    assertion.result,
    assertion.description,
    assertion.directive,
    assertion.scenarioId,
    assertion.match,
    assertion.have,
    assertion.want,
  ].join('\u0000');
}

function recordShape(record: EvidenceScenarioRecord): string {
  return [
    record.scenarioId,
    record.table,
    record.operation,
    record.identityId,
    record.expected,
    record.assertionNumber,
    record.assertionResult,
    record.match,
    record.status,
  ].join('\u0000');
}

interface StoredPassCheck {
  problem: string | null;
  totals: EvidenceTotals | null;
}

/**
 * Re-verifies a stored pass against its complete raw TAP and the current
 * authored scenario inventory. localStorage is local and editable, so derived
 * fields are never trusted on their own.
 */
function storedPassProblem(input: {
  rawTap: string | null;
  rawComplete: boolean;
  environment: EvidenceEnvironment;
  packIdentity: ExecutionEvidence['packIdentity'];
  testPackSha256: string | null;
  declaredPackSha256: string | null;
  plan: number | null;
  assertions: EvidenceAssertion[];
  records: EvidenceScenarioRecord[];
  totals: EvidenceTotals | null;
  suite: Suite | null;
  scenarios: Scenario[];
}): StoredPassCheck {
  const fail = (problem: string): StoredPassCheck => ({ problem, totals: null });
  if (!input.rawComplete || !input.rawTap) {
    return fail('a parsed pass requires the complete raw TAP artifact to be stored.');
  }
  if (!input.packIdentity || !input.testPackSha256) {
    return fail('a parsed pass requires recorded pack identity and a test-pack SHA-256.');
  }
  if (!input.suite) {
    return fail(
      'the authored suite and project recorded in this evidence no longer exist or no longer match.',
    );
  }
  if (
    input.environment.targetClass !== 'self-declared-local' ||
    !input.declaredPackSha256 ||
    input.testPackSha256 !== input.declaredPackSha256
  ) {
    return fail(
      'a parsed pass requires a self-declared local target and a matching test-pack SHA-256.',
    );
  }
  const parsed = parseTap(input.rawTap);
  if (parsed.errors.length > 0) {
    return fail('the stored raw TAP no longer parses as execution output.');
  }
  if (parsed.integrity.length > 0) {
    return fail('the stored raw TAP still contains integrity issues.');
  }
  if (targetClassFromText(parsed) !== 'self-declared-local') {
    return fail('the stored raw TAP does not declare a self-declared local target.');
  }
  if (parsed.environment.declaredPackSha256 !== input.declaredPackSha256) {
    return fail('the raw TAP declares a different test-pack SHA-256.');
  }
  if (parsed.plan === null || parsed.plan !== input.plan) {
    return fail('the stored plan does not match the raw TAP plan.');
  }
  const planProblem = tapCompletenessProblem(parsed);
  if (planProblem) {
    return fail(`the stored raw TAP is not a complete run: ${planProblem}`);
  }
  if (parsed.assertions.length !== input.assertions.length) {
    return fail('the stored assertions do not match the raw TAP.');
  }
  if (parsed.assertions.some((assertion) => assertion.result !== 'pass')) {
    return fail('the stored raw TAP contains non-passing assertions.');
  }

  // Re-derive scenario attribution from the artifact and the authored
  // inventory, then require the stored projection to match exactly.
  const matched = matchAssertions(parsed.assertions, input.scenarios);
  if (
    matched.assertions.some(
      (assertion) => assertion.match !== 'matched' || assertion.scenarioId === null,
    )
  ) {
    return fail('every assertion must map to exactly one authored scenario.');
  }
  if (
    matched.records.length !== input.scenarios.length ||
    matched.records.some(
      (record) => record.status !== 'passed' || record.assertionNumber === null,
    )
  ) {
    return fail('every authored scenario requires exactly one passing assertion.');
  }
  if (
    matched.assertions.some(
      (assertion, index) => assertionShape(assertion) !== assertionShape(input.assertions[index]),
    )
  ) {
    return fail('the stored assertions do not match the raw TAP and authored scenarios.');
  }
  if (
    matched.records.length !== input.records.length ||
    matched.records.some(
      (record, index) => recordShape(record) !== recordShape(input.records[index]),
    )
  ) {
    return fail('the stored scenario records do not match the raw TAP and authored scenarios.');
  }

  const count = (result: EvidenceAssertionResult) =>
    parsed.assertions.filter((assertion) => assertion.result === result).length;
  const totals: EvidenceTotals = {
    total: parsed.plan,
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
    unknown: count('unknown'),
    missing: matched.missing,
  };
  if (input.totals === null) {
    return fail('the stored totals are missing.');
  }
  if (recordShapeTotals(totals) !== recordShapeTotals(input.totals)) {
    return fail('the stored totals disagree with the raw TAP.');
  }
  return { problem: null, totals };
}

function recordShapeTotals(totals: EvidenceTotals): string {
  return [
    totals.total,
    totals.passed,
    totals.failed,
    totals.skipped,
    totals.unknown,
    totals.missing,
  ].join('\u0000');
}

function claimedTotals(value: unknown): EvidenceTotals | null {
  if (!isRecord(value)) return null;
  const total = asNumber(value.total);
  const passed = asNumber(value.passed);
  const failed = asNumber(value.failed);
  const skipped = asNumber(value.skipped);
  const unknown = asNumber(value.unknown);
  const missing = asNumber(value.missing);
  if (
    total === null ||
    passed === null ||
    failed === null ||
    skipped === null ||
    unknown === null ||
    missing === null
  ) {
    return null;
  }
  return { total, passed, failed, skipped, unknown, missing };
}

function normalizeEvidence(
  value: unknown,
  inventory: { suites: Suite[]; scenarios: Scenario[] },
): ExecutionEvidence | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.sourceFileName)) return null;
  if (!includes(EVIDENCE_FORMATS, value.format) || !includes(EXECUTION_STATUSES, value.status)) {
    return null;
  }
  if (!Array.isArray(value.assertions) || !Array.isArray(value.records)) return null;
  const assertions = value.assertions
    .map(normalizeAssertion)
    .filter((item): item is EvidenceAssertion => item !== null);
  const records = value.records
    .map(normalizeRecord)
    .filter((item): item is EvidenceScenarioRecord => item !== null);
  if (assertions.length === 0 && records.length === 0) return null;

  const pack = isRecord(value.packIdentity) ? value.packIdentity : null;
  const packIdentity =
    pack && isString(pack.projectId) && isString(pack.projectName) && isString(pack.suiteId)
      ? {
          projectId: pack.projectId,
          projectName: pack.projectName,
          suiteId: pack.suiteId,
          suiteName: asString(pack.suiteName),
          sqlFileName: isString(pack.sqlFileName) ? pack.sqlFileName : null,
        }
      : null;

  const count = (result: EvidenceAssertionResult) =>
    assertions.filter((item) => item.result === result).length;

  const environment = normalizeEnvironment(value.environment);
  const testPackSha256 = isString(value.testPackSha256)
    ? value.testPackSha256.slice(0, 128)
    : null;
  const declaredPackSha256 = isString(value.declaredPackSha256)
    ? value.declaredPackSha256.slice(0, 128)
    : null;
  const boundPass =
    environment.targetClass === 'self-declared-local' &&
    Boolean(packIdentity) &&
    Boolean(testPackSha256) &&
    testPackSha256 === declaredPackSha256;
  const plan = asNumber(value.plan);
  let totals: EvidenceTotals = {
    total: plan ?? assertions.length,
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
    unknown: count('unknown'),
    missing: records.filter((item) => item.status === 'missing').length,
  };
  const rawTapValue = isString(value.rawTap) ? value.rawTap.slice(0, 40000) : null;
  const rawComplete = value.rawComplete === true;
  const warnings = asStringArray(value.warnings);
  let status: ExecutionStatus = value.status;
  if (value.status === 'passed') {
    if (!boundPass) {
      status = 'incomplete';
      warnings.push(
        'Reclassified as incomplete on load: a parsed pass requires a self-declared local target and a matching test-pack SHA-256. This record was stored under the older rule.',
      );
    } else {
      const suite = packIdentity
        ? inventory.suites.find(
            (candidate) =>
              candidate.id === packIdentity.suiteId &&
              candidate.projectId === packIdentity.projectId,
          ) ?? null
        : null;
      const check = storedPassProblem({
        rawTap: rawTapValue,
        rawComplete,
        environment,
        packIdentity,
        testPackSha256,
        declaredPackSha256,
        plan,
        assertions,
        records,
        totals: claimedTotals(value.totals),
        suite,
        scenarios: suite
          ? inventory.scenarios.filter(
              (scenario) =>
                scenario.suiteId === suite.id && scenario.projectId === suite.projectId,
            )
          : [],
      });
      if (check.problem) {
        status = 'incomplete';
        warnings.push(`Reclassified as incomplete on load: ${check.problem}`);
      } else if (check.totals) {
        totals = check.totals;
      }
    }
  } else if (rawComplete && rawTapValue && status !== 'invalid') {
    const parsed = parseTap(rawTapValue);
    if (
      (parsed.plan !== null && plan !== null && parsed.plan !== plan) ||
      parsed.assertions.length !== assertions.length
    ) {
      status = 'incomplete';
      warnings.push(
        'Reclassified as incomplete on load: the stored derived fields disagree with the stored raw TAP.',
      );
    }
  }

  // Raw TAP is authoritative for totals whenever it parses, even for records
  // that were already downgraded.
  if (rawComplete && rawTapValue && status !== 'invalid') {
    const parsed = parseTap(rawTapValue);
    if (parsed.errors.length === 0 && parsed.assertions.length > 0) {
      totals = {
        total: parsed.plan ?? parsed.assertions.length,
        passed: parsed.assertions.filter((assertion) => assertion.result === 'pass').length,
        failed: parsed.assertions.filter((assertion) => assertion.result === 'fail').length,
        skipped: parsed.assertions.filter((assertion) => assertion.result === 'skip').length,
        unknown: parsed.assertions.filter((assertion) => assertion.result === 'unknown').length,
        missing: records.filter((record) => record.status === 'missing').length,
      };
    }
  }

  return {
    id: value.id.slice(0, 120),
    createdAt: asString(value.createdAt),
    sourceFileName: value.sourceFileName.slice(0, 160),
    format: value.format,
    artifactSha256: asString(value.artifactSha256).slice(0, 128),
    artifactBytes: asNumber(value.artifactBytes) ?? 0,
    testPackSha256,
    declaredPackSha256,
    packIdentity,
    environment,
    executedAt: isString(value.executedAt) ? value.executedAt.slice(0, 60) : null,
    plan,
    assertions,
    records,
    totals,
    status,
    warnings,
    errors: asStringArray(value.errors),
    rawExcerpt: asString(value.rawExcerpt).slice(0, 8000),
    rawTap: rawTapValue,
    rawComplete,
  };
}

function normalizeSettings(value: unknown): Settings {
  const candidate = isRecord(value) ? value : {};
  return {
    theme: includes(THEMES, candidate.theme) ? candidate.theme : DEFAULT_SETTINGS.theme,
    motion: includes(MOTIONS, candidate.motion) ? candidate.motion : DEFAULT_SETTINGS.motion,
    density: includes(DENSITIES, candidate.density) ? candidate.density : DEFAULT_SETTINGS.density,
    displayName: asString(candidate.displayName, DEFAULT_SETTINGS.displayName),
    persistence:
      typeof candidate.persistence === 'boolean'
        ? candidate.persistence
        : DEFAULT_SETTINGS.persistence,
  };
}

function highestRunNumber(runs: Run[]): number {
  return runs.reduce((highest, run) => {
    const match = /^RUN-(\d+)$/.exec(run.id);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
}

/**
 * Validates and migrates persisted demo state. Unknown top-level shapes and
 * future schema versions are rejected instead of being half-read. Invalid
 * entities are dropped, valid user-created projects, suites, scenarios and
 * runs are preserved, and completed run results are never rewritten.
 */
export function normalizeState(
  value: unknown,
  { recoverInterruptedRuns = true }: { recoverInterruptedRuns?: boolean } = {},
): DemoState | null {
  if (!isRecord(value)) return null;
  const version = isRecord(value) && typeof value.schemaVersion === 'number' ? value.schemaVersion : 1;
  if (version > CURRENT_STATE_VERSION) return null;
  if (
    !Array.isArray(value.projects) ||
    !Array.isArray(value.suites) ||
    !Array.isArray(value.scenarios) ||
    !Array.isArray(value.runs)
  ) {
    return null;
  }

  const base = createInitialState();
  const projects = value.projects
    .map(normalizeProject)
    .filter((project): project is Project => project !== null);
  if (projects.length === 0) return null;
  const projectIds = new Set(projects.map((project) => project.id));

  const suites = value.suites
    .map((suite) => normalizeSuite(suite, projectIds))
    .filter((suite): suite is Suite => suite !== null);
  const suiteIds = new Set(suites.map((suite) => suite.id));

  const scenarios = value.scenarios
    .map((scenario) => normalizeScenario(scenario, suiteIds))
    .filter((scenario): scenario is Scenario => scenario !== null);

  const runs = value.runs
    .map(normalizeRun)
    .filter((run): run is Run => run !== null);

  // Recover runs that were interrupted by a reload: complete the snapshot and
  // copy its observation onto the live scenario. A live storage update is
  // different: the originating tab is still responsible for completion.
  const recovered = recoverInterruptedRuns ? runs.filter((run) => run.status === 'running') : [];
  for (const run of recovered) {
    run.status = 'complete';
  }
  const recoveredResults = recovered.flatMap((run) => run.results);
  const recoveredScenarios = scenarios.map((scenario) => {
    const result = recoveredResults.find((item) => item.scenarioId === scenario.id);
    if (!result) return scenario;
    return {
      ...scenario,
      actual: result.actual,
      evidence: result.evidence,
      observation: result.provenance,
    };
  });

  const nextRunNumber =
    typeof value.nextRunNumber === 'number' && Number.isInteger(value.nextRunNumber)
      ? Math.max(value.nextRunNumber, highestRunNumber(runs) + 1)
      : Math.max(base.nextRunNumber, highestRunNumber(runs) + 1);

  const evidence = Array.isArray(value.evidence)
    ? value.evidence
        .map((item) => normalizeEvidence(item, { suites, scenarios: recoveredScenarios }))
        .filter((item): item is ExecutionEvidence => item !== null)
        .slice(0, MAX_EVIDENCE_RECORDS)
    : [];

  return {
    schemaVersion: CURRENT_STATE_VERSION,
    projects,
    suites,
    scenarios: recoveredScenarios,
    runs,
    evidence,
    settings: normalizeSettings(value.settings),
    activeProjectId:
      isString(value.activeProjectId) && projectIds.has(value.activeProjectId)
        ? value.activeProjectId
        : projects[0].id,
    nextRunNumber,
  };
}

/**
 * Evidence is stored newest first. Each record can carry up to 40 KB of raw TAP,
 * so the history is capped to keep well inside a browser's local storage quota.
 */
export const MAX_EVIDENCE_RECORDS = 50;

/** How many `:backup-<time>` copies of damaged saved data are kept. */
export const MAX_BACKUPS = 3;

/** Removes all but the newest {@link MAX_BACKUPS} backup copies. Never throws. */
export function pruneBackups(
  storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>,
  keep: number = MAX_BACKUPS,
  preserveKey?: string,
): void {
  try {
    storage ??= typeof window === 'undefined' ? undefined : window.localStorage;
    if (!storage) return;
    const prefix = `${STORAGE_KEY}:backup-`;
    const backups: { key: string; time: number }[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const time = Number(key.slice(prefix.length));
      backups.push({ key, time: Number.isFinite(time) ? time : 0 });
    }
    backups.sort((a, b) => {
      if (a.key === preserveKey) return -1;
      if (b.key === preserveKey) return 1;
      return b.time - a.time;
    });
    for (const { key } of backups.slice(keep)) storage.removeItem(key);
  } catch {
    /* storage unavailable — nothing to prune */
  }
}

export interface LoadResult {
  state: DemoState;
  /**
   * Set when saved data existed but could not be used (unparseable, invalid,
   * or from a newer version). `backupKey` names the untouched copy, or is
   * null when even the backup could not be written — callers must then not
   * overwrite the original key.
   */
  recovery: { backupKey: string | null } | null;
}

export function loadPersistedState(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  now: number = Date.now(),
): LoadResult {
  let raw: string | null = null;
  try {
    // Reading window.localStorage itself can throw in hardened browsers.
    storage ??= typeof window === 'undefined' ? undefined : window.localStorage;
    raw = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    /* storage unavailable — nothing to recover */
  }
  if (!raw) return { state: createInitialState(), recovery: null };
  let state: DemoState | null = null;
  try {
    state = normalizeState(JSON.parse(raw));
  } catch {
    /* unparseable — fall through to the backup */
  }
  if (state) return { state, recovery: null };
  let backupKey: string | null = `${STORAGE_KEY}:backup-${now}`;
  try {
    storage?.setItem(backupKey, raw);
  } catch {
    backupKey = null;
  }
  return { state: createInitialState(), recovery: { backupKey } };
}

export interface NewScenarioInput {
  projectId: string;
  suiteId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: ExpectedResult;
  rationale: string;
  evidenceNotes: string;
}

export function buildScenario(
  input: NewScenarioInput,
  existing: Scenario[],
  id: string,
  createdAt: string,
): Scenario {
  const duplicate = existing.find(
    (item) =>
      item.suiteId === input.suiteId &&
      item.table === input.table &&
      item.operation === input.operation &&
      item.identityId === input.identityId,
  );
  if (duplicate) {
    throw new Error('A check for this table, operation and identity already exists in the suite.');
  }
  return {
    id,
    projectId: input.projectId,
    suiteId: input.suiteId,
    table: input.table,
    operation: input.operation,
    identityId: input.identityId,
    expected: input.expected,
    actual: 'not-run',
    evidence: 'none',
    rationale:
      input.rationale.trim() ||
      'Expected access recorded in the workbench. Observation will remain unknown until a demo run.',
    evidenceNotes:
      input.evidenceNotes.trim() ||
      'No observation yet. This check stays “Not tested” until a demo run.',
    origin: 'created',
    createdAt,
    flagged: false,
    observation: observationProvenanceFor('not-run', 'created', input.identityId),
  };
}

/** Marks a run complete without touching its result snapshot. */
export function completeRun(run: Run): Run {
  return run.status === 'complete' ? run : { ...run, status: 'complete' };
}

export function applyRunCompletion(
  state: DemoState,
  runId: string,
  observations: Scenario[],
): DemoState {
  return {
    ...state,
    runs: state.runs.map((run) => (run.id === runId ? completeRun(run) : run)),
    scenarios: state.scenarios.map((scenario) => {
      const observed = observations.find((candidate) => candidate.id === scenario.id);
      return observed
        ? {
            ...scenario,
            actual: observed.actual,
            evidence: observed.evidence,
            observation: observed.observation,
          }
        : scenario;
    }),
  };
}
