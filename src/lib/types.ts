export type Operation = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

export type ExpectedResult = 'allow' | 'deny';

export type ObservedResult = 'allow' | 'deny' | 'unknown' | 'not-run' | 'privileged';

export type EvidenceTier = 'strong' | 'partial' | 'none';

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
}

export interface Project {
  id: string;
  name: string;
  schema: string;
  description: string;
  template: 'commerce' | 'editorial' | 'customer' | 'content' | 'blank';
  tables: TableDefinition[];
  createdAt: string;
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
}

export interface Run {
  id: string;
  projectId: string;
  suiteId: string;
  status: 'running' | 'complete';
  startedAt: string;
  durationMs: number;
  results: ScenarioResult[];
  note: string;
}

export interface Settings {
  theme: 'ink' | 'paper' | 'system';
  motion: 'full' | 'reduced';
  density: 'comfortable' | 'compact';
  displayName: string;
  persistence: boolean;
}

export interface DemoState {
  projects: Project[];
  suites: Suite[];
  scenarios: Scenario[];
  runs: Run[];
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
  observed: number;
  agreementPct: number;
  total: number;
}
