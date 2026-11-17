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
import type {
  DemoState,
  EvidenceTier,
  ExpectedResult,
  IdentityKind,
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
} from './types';

export const CURRENT_STATE_VERSION = 2;

const OPERATIONS: Operation[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const OBSERVATIONS: ObservedResult[] = ['allow', 'deny', 'unknown', 'not-run', 'privileged'];
const EVIDENCE: EvidenceTier[] = ['strong', 'partial', 'none'];
const OUTCOMES: Outcome[] = ['pass', 'fail', 'review', 'not-tested', 'privileged'];
const SOURCES: ObservationSource[] = ['demo-simulation', 'demo-fixture', 'imported', 'observed'];
const THEMES: Settings['theme'][] = ['ink', 'paper', 'system'];
const MOTIONS: Settings['motion'][] = ['full', 'reduced'];
const DENSITIES: Settings['density'][] = ['comfortable', 'compact'];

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

function normalizeProject(value: unknown): Project | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name)) return null;
  if (!Array.isArray(value.tables)) return null;
  return {
    ...(value as unknown as Project),
    tables: value.tables as Project['tables'],
    createdAt: asString(value.createdAt),
  };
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
export function normalizeState(value: unknown): DemoState | null {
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
  // copy its observation onto the live scenario. Completed runs are untouched.
  const recovered = runs.filter((run) => run.status === 'running');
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

  return {
    schemaVersion: CURRENT_STATE_VERSION,
    projects,
    suites,
    scenarios: recoveredScenarios,
    runs,
    settings: normalizeSettings(value.settings),
    activeProjectId:
      isString(value.activeProjectId) && projectIds.has(value.activeProjectId)
        ? value.activeProjectId
        : projects[0].id,
    nextRunNumber,
  };
}

export function loadPersistedState(): DemoState {
  if (typeof window === 'undefined') return createInitialState();
  try {
    const raw = window.localStorage.getItem('rls-spect-studio:v1');
    if (!raw) return createInitialState();
    return normalizeState(JSON.parse(raw)) ?? createInitialState();
  } catch {
    return createInitialState();
  }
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
