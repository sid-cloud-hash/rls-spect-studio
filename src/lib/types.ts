export type Operation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

export type ExpectedResult = 'allow' | 'deny';

export type ObservedResult = 'allow' | 'deny' | 'unknown' | 'not-run' | 'privileged';

export type EvidenceTier = 'strong' | 'partial' | 'none';

export type ImportedRlsState = 'enabled' | 'disabled' | 'not-found';

export type ImportedPolicyCommand = 'ALL' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

export type ImportedPolicyMode = 'PERMISSIVE' | 'RESTRICTIVE';

/** A test outcome — never a security verdict. */
export type Outcome = 'pass' | 'fail' | 'review' | 'not-tested' | 'privileged';

export type MatrixCellState =
  | 'allowed'
  | 'denied'
  | 'mismatch'
  | 'review'
  | 'untested'
  | 'privileged';

export type IdentityKind = 'anon' | 'authenticated' | 'privileged';

/**
 * Where an observation came from. Demo runs produce `demo-simulation` and
 * `demo-fixture`; `imported` marks authored harness scenarios; `observed` is not
 * produced yet. Neither may ever be inferred from demo data.
 */
export type ObservationSource =
  | 'demo-simulation'
  | 'demo-fixture'
  | 'imported'
  | 'observed';

export interface ObservationProvenance {
  source: ObservationSource;
  simulated: boolean;
  description: string;
}

export interface Identity {
  id: string;
  label: string;
  shortLabel: string;
  monogram: string;
  kind: IdentityKind;
  note: string;
}

export interface TableColumn {
  name: string;
  type: string;
}

export interface TableDefinition {
  name: string;
  columns: TableColumn[];
  policyCount: number;
  rlsEnabled: boolean;
  note?: string;
  schema?: string;
  rlsState?: ImportedRlsState;
  columnsComplete?: boolean;
  primaryKey?: string[];
}

export interface Project {
  id: string;
  name: string;
  schema: string;
  description: string;
  template: 'commerce' | 'editorial' | 'customer' | 'content' | 'blank' | 'imported';
  tables: TableDefinition[];
  createdAt: string;
  importedInventory?: ImportedInventory;
}

export interface Suite {
  id: string;
  projectId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface Scenario {
  id: string;
  projectId: string;
  suiteId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: ExpectedResult;
  actual: ObservedResult;
  evidence: EvidenceTier;
  rationale: string;
  evidenceNotes: string;
  origin: 'fixture' | 'created';
  createdAt: string;
  flagged: boolean;
  observation: ObservationProvenance;
}

export interface ScenarioResult {
  scenarioId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: ExpectedResult;
  actual: ObservedResult;
  evidence: EvidenceTier;
  rationale: string;
  evidenceNotes: string;
  outcome: Outcome;
  flagged: boolean;
  provenance: ObservationProvenance;
}

export type RunExecutionMode = 'demo-simulation';

export interface RunProvenance {
  origin: 'deterministic-demo-simulator';
  description: string;
  databaseContacted: boolean;
}

export interface Run {
  id: string;
  projectId: string;
  suiteId: string;
  status: 'running' | 'complete';
  startedAt: string;
  results: ScenarioResult[];
  note: string;
  executionMode: RunExecutionMode;
  provenance: RunProvenance;
}

export interface Settings {
  theme: 'ink' | 'paper' | 'system';
  motion: 'full' | 'reduced';
  density: 'comfortable' | 'compact';
  displayName: string;
  persistence: boolean;
}

export type EvidenceFormat = 'tap' | 'pg-prove' | 'json';

export type EvidenceAssertionResult = 'pass' | 'fail' | 'skip' | 'unknown';

/**
 * How an assertion relates to the authored suite. Anything other than
 * `matched` requires manual review and can never count as a pass.
 */
export type EvidenceMatch = 'matched' | 'unlisted' | 'unknown-id' | 'ambiguous';

/**
 * A parsed execution is only `passed` when the plan is complete, every
 * assertion matched exactly one scenario, and every assertion passed.
 * `incomplete` covers partial, ambiguous and skipped evidence.
 */
export type ExecutionStatus = 'passed' | 'failed' | 'incomplete' | 'invalid';

export type EvidenceTargetClass = 'self-declared-local' | 'self-declared-hosted' | 'unstated';

export interface EvidenceAssertion {
  number: number | null;
  description: string;
  result: EvidenceAssertionResult;
  directive: 'skip' | 'todo' | null;
  scenarioId: string | null;
  match: EvidenceMatch;
  have: string | null;
  want: string | null;
}

export type EvidenceScenarioStatus = 'passed' | 'failed' | 'skipped' | 'unknown' | 'missing';

export interface EvidenceScenarioRecord {
  scenarioId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: ExpectedResult;
  assertionNumber: number | null;
  assertionResult: EvidenceAssertionResult | null;
  match: EvidenceMatch;
  status: EvidenceScenarioStatus;
}

export interface EvidenceEnvironment {
  supabaseCliVersion: string | null;
  postgresVersion: string | null;
  pgtapVersion: string | null;
  /** Self-declared only: a hash or header cannot prove where SQL ran. */
  targetClass: EvidenceTargetClass;
}

export interface EvidencePackIdentity {
  projectId: string;
  projectName: string;
  suiteId: string;
  suiteName: string;
  sqlFileName: string | null;
}

export interface EvidenceTotals {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  unknown: number;
  missing: number;
}

/**
 * A locally stored record of one imported execution artifact. Timestamps are
 * recorded by this app; nothing here proves the artifact came from a
 * particular database.
 */
export interface ExecutionEvidence {
  id: string;
  createdAt: string;
  sourceFileName: string;
  format: EvidenceFormat;
  artifactSha256: string;
  artifactBytes: number;
  testPackSha256: string | null;
  declaredPackSha256: string | null;
  packIdentity: EvidencePackIdentity | null;
  environment: EvidenceEnvironment;
  executedAt: string | null;
  plan: number | null;
  assertions: EvidenceAssertion[];
  records: EvidenceScenarioRecord[];
  totals: EvidenceTotals;
  status: ExecutionStatus;
  warnings: string[];
  errors: string[];
  rawExcerpt: string;
  /** Full text when small enough to keep; used for JSON export re-verification. */
  rawTap: string | null;
  rawComplete: boolean;
}

export interface DemoState {
  schemaVersion: 3;
  projects: Project[];
  suites: Suite[];
  scenarios: Scenario[];
  runs: Run[];
  evidence: ExecutionEvidence[];
  settings: Settings;
  activeProjectId: string;
  nextRunNumber: number;
}

export interface RunSummary {
  pass: number;
  fail: number;
  review: number;
  notTested: number;
  privileged: number;
  /** pass + fail + review — every check that produced an observation. */
  observed: number;
  /** pass + fail — the only checks that can count toward agreement. */
  decided: number;
  agreementPct: number;
  total: number;
}

export interface SourceLocation {
  file: string;
  line: number;
  statement: number;
}

export interface ImportedColumn {
  name: string;
  type: string;
  nullable: boolean;
  hasDefault: boolean;
  generated: boolean;
}

export interface ImportedForeignKey {
  columns: string[];
  referencedSchema: string;
  referencedTable: string;
  referencedColumns: string[];
}

export interface ImportedPolicyEvent {
  action: 'created' | 'altered' | 'renamed' | 'dropped';
  policyName: string;
  schema: string;
  table: string;
  location: SourceLocation;
  note: string;
}

export interface ImportedPolicy {
  id: string;
  schema: string;
  table: string;
  name: string;
  command: ImportedPolicyCommand;
  roles: string[];
  mode: ImportedPolicyMode;
  using: string | null;
  withCheck: string | null;
  expressionsTruncated: boolean;
  location: SourceLocation;
}

export interface ImportedTable {
  schema: string;
  name: string;
  displayName: string;
  columns: ImportedColumn[];
  columnsComplete: boolean;
  primaryKey: string[];
  foreignKeys: ImportedForeignKey[];
  rls: ImportedRlsState;
  rlsLocations: SourceLocation[];
  /** FORCE ROW LEVEL SECURITY seen last (applies RLS to the table owner). Absent in older inventories. */
  forced?: boolean;
  definedInFiles: boolean;
  policies: ImportedPolicy[];
  locations: SourceLocation[];
}

export type ImportedStatementStatus = 'parsed' | 'warning' | 'unsupported';

export interface ImportedStatement {
  location: SourceLocation;
  kind: string;
  status: ImportedStatementStatus;
  summary: string;
}

export interface ImportedFileInfo {
  name: string;
  size: number;
  statements: number;
}

export interface ImportedView {
  schema: string;
  name: string;
  displayName: string;
  /** Materialized views never apply RLS of the tables they read. */
  materialized: boolean;
  /** security_invoker = true: the caller's RLS applies (PostgreSQL 15+). */
  securityInvoker: boolean;
  /** Tables named after FROM or JOIN, as "schema.name". */
  sources: string[];
  location: SourceLocation;
}

export interface ImportedInventory {
  version: 2;
  importedAt: string;
  files: ImportedFileInfo[];
  tables: ImportedTable[];
  /** Views created in the files. Absent in older inventories. */
  views?: ImportedView[];
  policyEvents: ImportedPolicyEvent[];
  statements: ImportedStatement[];
  warnings: string[];
  stats: {
    totalStatements: number;
    parsed: number;
    needsReview: number;
    tables: number;
    policies: number;
    incompleteTables: number;
  };
}

export interface MigrationFileInput {
  name: string;
  size: number;
  text: string;
}

export interface ParseMigrationResult {
  inventory: ImportedInventory | null;
  errors: string[];
}

export interface PolicySuggestion {
  operation: Operation;
  covered: boolean;
  policyCount: number;
  hint: string;
  caveat?: string;
}
