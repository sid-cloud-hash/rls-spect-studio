import { describe, expect, it } from 'vitest';
import {
  applyRunCompletion,
  buildScenario,
  completeRun,
  loadPersistedState,
  normalizeState,
  observationProvenanceFor,
  STORAGE_KEY,
} from './demoState';
import { parseMigrationFiles } from './sqlImport';
import { prepareDemoRun } from './engine';
import { createInitialState } from '../data/fixtures';
import type { DemoState, Run, Scenario } from './types';

const createdAt = '2026-11-16T12:00:00.000Z';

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
    expect(kept?.evidence?.[0].status).toBe('passed');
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

describe('project and inventory validation', () => {
  const base = createInitialState();
  const withProject = (project: Record<string, unknown>) =>
    normalizeState({ ...base, projects: [{ ...base.projects[0], ...project }, ...base.projects.slice(1)] });

  it('keeps valid fixtures unchanged', () => {
    expect(normalizeState(base)?.projects).toEqual(base.projects);
  });

  it('repairs a table with missing fields instead of passing it through', () => {
    const project = withProject({ tables: [{ name: 'orders' }, { columns: [] }, 'x'] })?.projects[0];
    expect(project?.tables).toEqual([
      { name: 'orders', columns: [], policyCount: 0, rlsEnabled: false },
    ]);
  });

  it('keeps the project but empties tables that are not a list', () => {
    const project = withProject({ tables: 'nope' })?.projects[0];
    expect(project?.id).toBe(base.projects[0].id);
    expect(project?.tables).toEqual([]);
  });

  it('keeps a valid imported inventory and drops malformed ones or tables', () => {
    const { inventory } = parseMigrationFiles([
      {
        name: '001.sql',
        size: 0,
        text: 'create table public.notes (id uuid primary key, owner_id uuid not null);\nalter table public.notes enable row level security;\ncreate policy "own" on public.notes for select using (owner_id = auth.uid());',
      },
    ]);
    expect(inventory).not.toBeNull();
    const kept = withProject({ template: 'imported', importedInventory: inventory })?.projects[0];
    expect(kept?.importedInventory).toEqual(inventory);

    const badTable = { ...inventory!.tables[0], policies: [{ name: 'half a policy' }] };
    const filtered = withProject({
      importedInventory: { ...inventory, tables: [badTable, inventory!.tables[0]] },
    })?.projects[0];
    expect(filtered?.importedInventory?.tables).toEqual([inventory!.tables[0]]);

    const dropped = withProject({ importedInventory: { version: 2, tables: 'nope' } })?.projects[0];
    expect(dropped?.importedInventory).toBeUndefined();
  });
});

describe('loading persisted state', () => {
  function memoryStorage(initial: Record<string, string>) {
    const data = new Map(Object.entries(initial));
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
  }

  it('loads valid saved state without a backup', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(createInitialState()) });
    const result = loadPersistedState(storage, 1);
    expect(result.recovery).toBeNull();
    expect(storage.data.size).toBe(1);
  });

  it('starts fresh without a backup when nothing is saved', () => {
    const result = loadPersistedState(memoryStorage({}), 1);
    expect(result.recovery).toBeNull();
    expect(result.state.projects.length).toBeGreaterThan(0);
  });

  for (const raw of ['{not json', '{"schemaVersion":99}', JSON.stringify({ ...createInitialState(), schemaVersion: 4 })]) {
    it(`backs up unreadable data before falling back: ${raw.slice(0, 20)}`, () => {
      const storage = memoryStorage({ [STORAGE_KEY]: raw });
      const result = loadPersistedState(storage, 1234);
      expect(result.recovery).toEqual({ backupKey: `${STORAGE_KEY}:backup-1234` });
      expect(storage.data.get(`${STORAGE_KEY}:backup-1234`)).toBe(raw);
      expect(storage.data.get(STORAGE_KEY)).toBe(raw);
      expect(result.state.projects.length).toBeGreaterThan(0);
    });
  }

  it('reports a failed backup so the caller can avoid overwriting', () => {
    const result = loadPersistedState(
      {
        getItem: () => '{not json',
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      },
      1,
    );
    expect(result.recovery).toEqual({ backupKey: null });
  });
});
