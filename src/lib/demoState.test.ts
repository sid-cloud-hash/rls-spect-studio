import { describe, expect, it } from 'vitest';
import {
  applyRunCompletion,
  buildScenario,
  completeRun,
  normalizeState,
  observationProvenanceFor,
} from './demoState';
import { prepareDemoRun } from './engine';
import { parseTap } from './evidence/tap';
import { createInitialState } from '../data/fixtures';
import type { DemoState, ExecutionEvidence, Run, Scenario } from './types';

const createdAt = '2026-11-16T12:00:00.000Z';

const PACK_HASH = 'b'.repeat(64);
const VALID_RAW_TAP = [
  'TAP version 13',
  '# target: local disposable stack',
  `# test-pack-sha256: ${PACK_HASH}`,
  '1..1',
  'ok 1 - Scenario scenario-a: x',
].join('\n');

function passedEvidence(overrides: Partial<ExecutionEvidence> = {}): ExecutionEvidence {
  const assertions = parseTap(VALID_RAW_TAP).assertions.map((assertion) => ({
    ...assertion,
    scenarioId: 'scenario-a',
    match: 'matched' as const,
  }));
  return {
    id: 'EVD-valid',
    createdAt,
    sourceFileName: 'run.tap',
    format: 'tap',
    artifactSha256: 'a'.repeat(64),
    artifactBytes: 10,
    testPackSha256: PACK_HASH,
    declaredPackSha256: PACK_HASH,
    packIdentity: {
      projectId: 'proj-commerce',
      projectName: 'Imported',
      suiteId: 'suite-imported',
      suiteName: 'Imported suite',
      sqlFileName: 'x.sql',
    },
    environment: {
      supabaseCliVersion: null,
      postgresVersion: null,
      pgtapVersion: null,
      targetClass: 'self-declared-local',
    },
    executedAt: null,
    plan: 1,
    assertions,
    records: [
      {
        scenarioId: 'scenario-a',
        table: 'orders',
        operation: 'SELECT',
        identityId: 'user-a',
        expected: 'deny',
        assertionNumber: 1,
        assertionResult: 'pass',
        match: 'matched',
        status: 'passed',
      },
    ],
    totals: { total: 1, passed: 1, failed: 0, skipped: 0, unknown: 0, missing: 0 },
    status: 'passed',
    warnings: [],
    errors: [],
    rawExcerpt: VALID_RAW_TAP,
    rawTap: VALID_RAW_TAP,
    rawComplete: true,
    ...overrides,
  };
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    id: 'scenario-user-1',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'not-run',
    evidence: 'none',
    rationale: 'A customer must not read another customer order.',
    evidenceNotes: '',
    origin: 'created',
    createdAt,
    flagged: false,
    observation: observationProvenanceFor('not-run', 'created', 'user-a'),
    ...overrides,
  };
}

function stateWith(overrides: Partial<DemoState> = {}): DemoState {
  return { ...createInitialState(), ...overrides };
}

const importedSuite = {
  id: 'suite-imported',
  projectId: 'proj-commerce',
  name: 'Imported suite',
  description: '',
  createdAt,
};

function importedScenario(overrides: Partial<Scenario> = {}): Scenario {
  return scenario({
    id: 'scenario-a',
    suiteId: 'suite-imported',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    ...overrides,
  });
}

function stateWithEvidence(
  records: ExecutionEvidence[],
  scenarios: Scenario[] = [importedScenario()],
) {
  const base = createInitialState();
  return {
    ...base,
    schemaVersion: 3,
    suites: [...base.suites, importedSuite],
    scenarios: [...base.scenarios, ...scenarios],
    evidence: records,
  };
}

function twoScenarios(): Scenario[] {
  return [
    importedScenario(),
    importedScenario({
      id: 'scenario-b',
      operation: 'UPDATE',
      identityId: 'user-b',
      expected: 'allow',
    }),
  ];
}

const TWO_SCENARIO_RAW_TAP = [
  'TAP version 13',
  '# target: local disposable stack',
  `# test-pack-sha256: ${PACK_HASH}`,
  '1..2',
  'ok 1 - Scenario scenario-a: x',
  'ok 2 - Scenario scenario-b: y',
].join('\n');

function twoScenarioEvidence(): ExecutionEvidence {
  const [first, second] = parseTap(TWO_SCENARIO_RAW_TAP).assertions;
  const record = (
    scenarioId: string,
    assertionNumber: number,
    overrides: Partial<ExecutionEvidence['records'][number]> = {},
  ) => ({
    scenarioId,
    table: 'orders',
    operation: 'SELECT' as const,
    identityId: 'user-a',
    expected: 'deny' as const,
    assertionNumber,
    assertionResult: 'pass' as const,
    match: 'matched' as const,
    status: 'passed' as const,
    ...overrides,
  });
  return {
    ...passedEvidence(),
    plan: 2,
    assertions: [
      { ...first, scenarioId: 'scenario-a', match: 'matched' },
      { ...second, scenarioId: 'scenario-b', match: 'matched' },
    ],
    records: [
      record('scenario-a', 1),
      record('scenario-b', 2, { operation: 'UPDATE', identityId: 'user-b', expected: 'allow' }),
    ],
    totals: { total: 2, passed: 2, failed: 0, skipped: 0, unknown: 0, missing: 0 },
    rawExcerpt: TWO_SCENARIO_RAW_TAP,
    rawTap: TWO_SCENARIO_RAW_TAP,
  };
}

describe('scenario creation', () => {
  it('creates an untested scenario with explicit provenance', () => {
    const created = buildScenario(
      {
        projectId: 'proj-commerce',
        suiteId: 'suite-orbit',
        table: 'orders',
        operation: 'SELECT',
        identityId: 'user-a',
        expected: 'deny',
        rationale: '',
        evidenceNotes: '',
      },
      [],
      'scenario-new',
      createdAt,
    );

    expect(created.actual).toBe('not-run');
    expect(created.origin).toBe('created');
    expect(created.observation.source).toBe('demo-simulation');
    expect(created.observation.simulated).toBe(true);
    expect(created.rationale.length).toBeGreaterThan(0);
    expect(created.evidenceNotes.length).toBeGreaterThan(0);
  });

  it('rejects a duplicate table, operation and identity in the same suite', () => {
    const existing = [scenario()];
    expect(() =>
      buildScenario(
        {
          projectId: 'proj-commerce',
          suiteId: 'suite-orbit',
          table: 'orders',
          operation: 'SELECT',
          identityId: 'user-a',
          expected: 'allow',
          rationale: '',
          evidenceNotes: '',
        },
        existing,
        'scenario-duplicate',
        createdAt,
      ),
    ).toThrow(/already exists/i);
  });

  it('allows the same check in a different suite', () => {
    const other = scenario({ suiteId: 'suite-atlas' });
    expect(() =>
      buildScenario(
        {
          projectId: 'proj-commerce',
          suiteId: 'suite-orbit',
          table: 'orders',
          operation: 'SELECT',
          identityId: 'user-a',
          expected: 'deny',
          rationale: '',
          evidenceNotes: '',
        },
        [other],
        'scenario-new',
        createdAt,
      ),
    ).not.toThrow();
  });
});

describe('run completion', () => {
  it('copies the observation onto live scenarios without rewriting history', () => {
    const base = stateWith();
    const target = base.scenarios[0];
    const prepared = prepareDemoRun({
      runId: 'RUN-0090',
      projectId: target.projectId,
      suiteId: target.suiteId,
      scenarios: [target],
      identityKinds: { [target.identityId]: 'authenticated' },
    });
    const started: DemoState = {
      ...base,
      runs: [{ ...prepared.run }, ...base.runs],
    };

    const completed = applyRunCompletion(started, 'RUN-0090', prepared.scenarios);
    const run = completed.runs.find((item) => item.id === 'RUN-0090');

    expect(run?.status).toBe('complete');
    expect(run?.results).toHaveLength(1);
    expect(run?.results[0].provenance.simulated).toBe(true);
    expect(completed.scenarios[0].actual).toBe(prepared.scenarios[0].actual);
    expect(completed.scenarios[0].observation).toEqual(prepared.scenarios[0].observation);

    const historical = completed.runs.filter((item) => item.id !== 'RUN-0090');
    expect(historical.map((item) => item.results)).toEqual(
      base.runs.map((item) => item.results),
    );
  });

  it('does not change a completed snapshot when completing again', () => {
    const run: Run = createInitialState().runs[0];
    expect(completeRun(run)).toBe(run);
  });
});

describe('persisted state validation and migration', () => {
  it('rejects unknown shapes and future schema versions', () => {
    expect(normalizeState(null)).toBeNull();
    expect(normalizeState('state')).toBeNull();
    expect(normalizeState({ ...createInitialState(), schemaVersion: 4 })).toBeNull();
    expect(normalizeState({ schemaVersion: 2, projects: [] })).toBeNull();
  });

  it('migrates unversioned state and upgrades it to the current version', () => {
    const legacy = { ...createInitialState() } as Record<string, unknown>;
    delete legacy.schemaVersion;
    const migrated = normalizeState(legacy);
    expect(migrated?.schemaVersion).toBe(3);
    expect(migrated?.projects.length).toBeGreaterThan(0);
    for (const item of migrated?.scenarios ?? []) {
      expect(item.observation.simulated).toBe(true);
    }
  });

  it('upgrades version 2 state to an empty evidence list', () => {
    const v2 = { ...createInitialState(), schemaVersion: 2 } as Record<string, unknown>;
    delete v2.evidence;
    const migrated = normalizeState(v2);
    expect(migrated?.schemaVersion).toBe(3);
    expect(migrated?.evidence).toEqual([]);
  });

  it('downgrades stored passes that predate target and pack binding', () => {
    const assertion = {
      number: 1,
      description: 'ok 1 - Scenario scenario-a: x',
      result: 'pass',
      directive: null,
      scenarioId: 'scenario-a',
      match: 'matched',
      have: null,
      want: null,
    };
    const record = {
      scenarioId: 'scenario-a',
      table: 'orders',
      operation: 'SELECT',
      identityId: 'user-a',
      expected: 'deny',
      assertionNumber: 1,
      assertionResult: 'pass',
      match: 'matched',
      status: 'passed',
    };
    const legacyEvidence = {
      id: 'EVD-legacy',
      createdAt,
      sourceFileName: 'run.tap',
      format: 'tap',
      artifactSha256: 'a'.repeat(64),
      artifactBytes: 10,
      testPackSha256: 'b'.repeat(64),
      declaredPackSha256: 'b'.repeat(64),
      packIdentity: {
        projectId: 'proj-imported',
        projectName: 'Imported',
        suiteId: 'suite-imported',
        suiteName: 'Imported suite',
        sqlFileName: 'x.sql',
      },
      environment: { targetClass: 'unstated' },
      executedAt: null,
      plan: 1,
      assertions: [assertion],
      records: [record],
      totals: { total: 1, passed: 1, failed: 0, skipped: 0, unknown: 0, missing: 0 },
      status: 'passed',
      warnings: [],
      errors: [],
      rawExcerpt: '',
      rawTap: null,
      rawComplete: false,
    };

    const downgraded = normalizeState({
      ...createInitialState(),
      schemaVersion: 3,
      evidence: [legacyEvidence],
    });
    expect(downgraded?.evidence?.[0].status).toBe('incomplete');
    expect(
      downgraded?.evidence?.[0].warnings.some((warning) => /Reclassified as incomplete/i.test(warning)),
    ).toBe(true);

    const bound = {
      ...legacyEvidence,
      id: 'EVD-bound',
      environment: { targetClass: 'self-declared-local' },
    };
    const kept = normalizeState({ ...createInitialState(), schemaVersion: 3, evidence: [bound] });
    expect(kept?.evidence?.[0].status).toBe('incomplete');
    expect(
      kept?.evidence?.[0].warnings.some((warning) => /raw TAP/i.test(warning)),
    ).toBe(true);
  });

  it('keeps a stored pass only when complete raw TAP agrees with its derived fields', () => {
    const record = passedEvidence();
    const normalized = normalizeState(stateWithEvidence([record]));
    expect(normalized?.evidence?.[0].status).toBe('passed');
  });

  it('keeps a valid two-assertion, two-scenario stored pass', () => {
    const normalized = normalizeState(
      stateWithEvidence([twoScenarioEvidence()], twoScenarios()),
    );
    expect(normalized?.evidence?.[0].status).toBe('passed');
  });

  it('downgrades a stored pass whose raw TAP has only a pg_prove test count', () => {
    const rawTap = [
      'TAP version 13',
      '# target: local disposable stack',
      `# test-pack-sha256: ${PACK_HASH}`,
      'ok 1 - Scenario scenario-a: x',
      'Files=1, Tests=1',
      'Result: PASS',
      'All tests successful.',
    ].join('\n');
    const parsed = parseTap(rawTap);
    const record = passedEvidence({
      plan: 1,
      rawTap,
      rawExcerpt: rawTap,
      assertions: parsed.assertions.map((assertion) => ({
        ...assertion,
        scenarioId: 'scenario-a',
        match: 'matched' as const,
      })),
    });

    const normalized = normalizeState(stateWithEvidence([record]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) => /TAP plan|complete run/i.test(warning)),
    ).toBe(true);
  });

  it('downgrades a stored pass whose TAP plan exceeds the captured assertions', () => {
    const base = twoScenarioEvidence();
    const alteredRaw = TWO_SCENARIO_RAW_TAP.replace('1..2', '1..3');
    const altered = {
      ...base,
      plan: 3,
      rawTap: alteredRaw,
      rawExcerpt: alteredRaw,
      totals: { total: 3, passed: 2, failed: 0, skipped: 0, unknown: 0, missing: 0 },
    };

    const normalized = normalizeState(stateWithEvidence([altered], twoScenarios()));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) =>
        /assertions? but the TAP plan|complete run/i.test(warning),
      ),
    ).toBe(true);
  });

  it('downgrades a stored pass whose assertion count exceeds the TAP plan', () => {
    const base = twoScenarioEvidence();
    const alteredRaw = TWO_SCENARIO_RAW_TAP.replace('1..2', '1..1');
    const altered = {
      ...base,
      plan: 1,
      rawTap: alteredRaw,
      rawExcerpt: alteredRaw,
      totals: { total: 1, passed: 2, failed: 0, skipped: 0, unknown: 0, missing: 0 },
    };

    const normalized = normalizeState(stateWithEvidence([altered], twoScenarios()));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose TAP plan is not positive', () => {
    const base = passedEvidence();
    const alteredRaw = VALID_RAW_TAP.replace('1..1', '1..0').replace(
      'ok 1 - Scenario scenario-a: x',
      '',
    );
    const altered = {
      ...base,
      plan: 0,
      assertions: [],
      rawTap: alteredRaw,
      rawExcerpt: alteredRaw,
      totals: { total: 0, passed: 0, failed: 0, skipped: 0, unknown: 0, missing: 1 },
    };

    const normalized = normalizeState(stateWithEvidence([altered]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) => /positive integer/i.test(warning)),
    ).toBe(true);
  });

  it('downgrades a stored pass whose recorded project does not match the suite', () => {
    const base = twoScenarioEvidence();
    const moved = base.packIdentity
      ? { ...base, packIdentity: { ...base.packIdentity, projectId: 'proj-other' } }
      : base;

    const normalized = normalizeState(stateWithEvidence([moved], twoScenarios()));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) => /suite and project/i.test(warning)),
    ).toBe(true);
  });

  it('downgrades a stored pass whose suite no longer exists', () => {
    const base = createInitialState();
    const normalized = normalizeState({
      ...base,
      schemaVersion: 3,
      evidence: [twoScenarioEvidence()],
    });
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass when a scenario belongs to another project', () => {
    const two = [
      importedScenario(),
      importedScenario({
        id: 'scenario-b',
        projectId: 'proj-other',
        operation: 'UPDATE',
        identityId: 'user-b',
        expected: 'allow',
      }),
    ];

    const normalized = normalizeState(stateWithEvidence([twoScenarioEvidence()], two));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose derived fields disagree with the raw TAP', () => {
    const tampered = passedEvidence();
    tampered.assertions[0].description = 'Scenario scenario-a: forged wording';

    const normalized = normalizeState(stateWithEvidence([tampered]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) => /raw TAP/i.test(warning)),
    ).toBe(true);
  });

  it('downgrades a stored pass whose raw TAP is truncated or missing', () => {
    const truncated = passedEvidence({ rawComplete: false });
    const missing = passedEvidence({ rawTap: null });

    const normalized = normalizeState(
      stateWithEvidence([truncated, { ...missing, id: 'EVD-missing' }]),
    );
    expect(normalized?.evidence?.map((item) => item.status)).toEqual([
      'incomplete',
      'incomplete',
    ]);
  });

  it('never upgrades an incomplete stored record with valid raw TAP', () => {
    const incomplete = passedEvidence({ status: 'incomplete' });
    const normalized = normalizeState(stateWithEvidence([incomplete]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose scenario record was removed', () => {
    const removed = passedEvidence({ records: [] });
    const normalized = normalizeState(stateWithEvidence([removed]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(
      normalized?.evidence?.[0].warnings.some((warning) => /scenario records|mismatch/i.test(warning)),
    ).toBe(true);
  });

  it('downgrades a stored pass whose scenario record was duplicated', () => {
    const base = passedEvidence();
    const duplicated = { ...base, records: [base.records[0], base.records[0]] };
    const normalized = normalizeState(stateWithEvidence([duplicated]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose record references an unknown scenario', () => {
    const base = passedEvidence();
    const forged = {
      ...base,
      assertions: base.assertions.map((assertion) => ({
        ...assertion,
        scenarioId: 'scenario-z',
      })),
      records: base.records.map((record) => ({ ...record, scenarioId: 'scenario-z' })),
    };
    const normalized = normalizeState(stateWithEvidence([forged]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose match classification was rewritten', () => {
    const base = passedEvidence();
    const forged = {
      ...base,
      assertions: base.assertions.map((assertion) => ({ ...assertion, match: 'ambiguous' as const })),
      records: base.records.map((record) => ({ ...record, match: 'ambiguous' as const })),
    };
    const normalized = normalizeState(stateWithEvidence([forged]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('downgrades a stored pass whose scenario records were reordered', () => {
    const base = twoScenarioEvidence();
    const reordered = { ...base, records: [base.records[1], base.records[0]] };
    const normalized = normalizeState(
      stateWithEvidence([reordered], [
        importedScenario(),
        importedScenario({
          id: 'scenario-b',
          table: 'orders',
          operation: 'UPDATE',
          identityId: 'user-b',
          expected: 'allow',
        }),
      ]),
    );
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
  });

  it('recomputes totals from raw TAP instead of trusting stored totals', () => {
    const tampered = passedEvidence({
      totals: { total: 99, passed: 1, failed: 0, skipped: 0, unknown: 0, missing: 0 },
    });
    const normalized = normalizeState(stateWithEvidence([tampered]));
    expect(normalized?.evidence?.[0].status).toBe('incomplete');
    expect(normalized?.evidence?.[0].totals.total).toBe(1);
  });

  it('preserves user-created projects and scenarios', () => {
    const base = createInitialState();
    const userProject = {
      id: 'proj-user',
      name: 'User workspace',
      schema: 'public',
      description: 'Kept across reloads.',
      template: 'blank' as const,
      tables: [],
      createdAt,
    };
    const userSuite = {
      id: 'suite-user',
      projectId: 'proj-user',
      name: 'User suite',
      description: '',
      createdAt,
    };
    const userScenario = scenario({ id: 'scenario-user', suiteId: 'suite-user', projectId: 'proj-user' });

    const normalized = normalizeState({
      ...base,
      projects: [...base.projects, userProject],
      suites: [...base.suites, userSuite],
      scenarios: [...base.scenarios, userScenario],
      activeProjectId: 'proj-user',
    });

    expect(normalized?.projects.some((item) => item.id === 'proj-user')).toBe(true);
    expect(normalized?.suites.some((item) => item.id === 'suite-user')).toBe(true);
    expect(normalized?.scenarios.some((item) => item.id === 'scenario-user')).toBe(true);
    expect(normalized?.activeProjectId).toBe('proj-user');
  });

  it('drops invalid entities but keeps valid siblings', () => {
    const base = createInitialState();
    const normalized = normalizeState({
      ...base,
      scenarios: [...base.scenarios, { id: 'broken', operation: 'TRUNCATE' }],
      suites: [...base.suites, { id: 'orphan', projectId: 'missing', name: 'Orphan' }],
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.scenarios.some((item) => item.id === 'broken')).toBe(false);
    expect(normalized?.suites.some((item) => item.id === 'orphan')).toBe(false);
    expect(normalized?.scenarios.length).toBe(base.scenarios.length);
  });

  it('completes interrupted runs and applies their observation to scenarios', () => {
    const base = createInitialState();
    const target = base.scenarios[0];
    const prepared = prepareDemoRun({
      runId: 'RUN-0050',
      projectId: target.projectId,
      suiteId: target.suiteId,
      scenarios: [target],
      identityKinds: { [target.identityId]: 'authenticated' },
    });

    const normalized = normalizeState({ ...base, runs: [prepared.run, ...base.runs] });
    const recovered = normalized?.runs.find((item) => item.id === 'RUN-0050');
    const recoveredScenario = normalized?.scenarios.find((item) => item.id === target.id);

    expect(recovered?.status).toBe('complete');
    expect(recovered?.results).toHaveLength(1);
    expect(recoveredScenario?.actual).toBe(prepared.scenarios[0].actual);
    expect(recoveredScenario?.observation).toEqual(prepared.scenarios[0].observation);
  });

  it('clamps the next run number to the highest existing run', () => {
    const base = createInitialState();
    const normalized = normalizeState({ ...base, nextRunNumber: 1 });
    expect(normalized?.nextRunNumber).toBeGreaterThan(1);
    expect(normalized?.nextRunNumber).toBe(42);
  });

  it('repairs settings and invalid active project selections', () => {
    const normalized = normalizeState({
      ...createInitialState(),
      activeProjectId: 'missing',
      settings: { theme: 'neon' },
    });
    expect(normalized?.activeProjectId).toBe(normalized?.projects[0].id);
    expect(normalized?.settings.theme).toBe('ink');
    expect(normalized?.settings.persistence).toBe(true);
  });

  it('infers provenance for legacy results without rewriting outcomes', () => {
    const base = createInitialState();
    const legacyRun = JSON.parse(JSON.stringify(base.runs[0])) as Record<string, unknown>;
    const results = legacyRun.results as Record<string, unknown>[];
    delete results[0].provenance;
    const normalized = normalizeState({ ...base, runs: [legacyRun, ...base.runs] });
    const run = normalized?.runs.find((item) => item.id === legacyRun.id);
    expect(run?.results[0].provenance.simulated).toBe(true);
    expect(run?.results[0].outcome).toBe(base.runs[0].results[0].outcome);
  });
});
