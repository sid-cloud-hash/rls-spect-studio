import { describe, expect, it } from 'vitest';
import {
  cellStateForScenario,
  classifyResult,
  classifyScenario,
  summarizeResults,
  toScenarioResult,
} from './classify';
import {
  DEMO_SIMULATION_PROVENANCE,
  hashString,
  prepareDemoRun,
  PRIVILEGED_OBSERVATION_PROVENANCE,
  simulateObservation,
} from './engine';
import type { Scenario, ScenarioResult } from './types';

function result(overrides: Partial<ScenarioResult> = {}): ScenarioResult {
  return {
    scenarioId: 'a',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale: '',
    evidenceNotes: '',
    outcome: 'pass',
    flagged: false,
    provenance: DEMO_SIMULATION_PROVENANCE,
    ...overrides,
  };
}

describe('RLS evidence classification', () => {
  it('keeps the service role out of user-facing outcomes', () => {
    expect(
      classifyScenario({
        identityKind: 'privileged',
        expected: 'deny',
        actual: 'allow',
        evidence: 'strong',
      }),
    ).toBe('privileged');
  });

  it('never turns an unknown observation into a pass', () => {
    expect(
      classifyScenario({
        identityKind: 'authenticated',
        expected: 'deny',
        actual: 'unknown',
        evidence: 'strong',
      }),
    ).toBe('review');
  });

  it('never turns missing evidence into a pass', () => {
    expect(
      classifyScenario({
        identityKind: 'authenticated',
        expected: 'allow',
        actual: 'allow',
        evidence: 'none',
      }),
    ).toBe('review');
  });

  it('passes only when a real observation agrees with intent', () => {
    expect(
      classifyScenario({
        identityKind: 'authenticated',
        expected: 'deny',
        actual: 'deny',
        evidence: 'strong',
      }),
    ).toBe('pass');
  });

  it('classifies a mismatch as review when evidence is partial', () => {
    expect(
      classifyScenario({
        identityKind: 'authenticated',
        expected: 'deny',
        actual: 'allow',
        evidence: 'partial',
      }),
    ).toBe('review');
  });

  it('classifies a strongly evidenced mismatch as a failing test', () => {
    expect(
      classifyScenario({
        identityKind: 'authenticated',
        expected: 'deny',
        actual: 'allow',
        evidence: 'strong',
      }),
    ).toBe('fail');
  });

  it('uses expected intent to distinguish allowed and denied cells', () => {
    expect(cellStateForScenario('pass', 'allow')).toBe('allowed');
    expect(cellStateForScenario('pass', 'deny')).toBe('denied');
    expect(cellStateForScenario('fail', 'deny')).toBe('mismatch');
  });

  it('copies observation provenance into the run result', () => {
    const scenario = { ...scenarioFor({ actual: 'allow', evidence: 'strong' }), expected: 'allow' as const };
    const classified = toScenarioResult(scenario, 'authenticated');
    expect(classified.provenance).toBe(scenario.observation);
    expect(classified.outcome).toBe('pass');
  });
});

describe('agreement is pass over decided checks', () => {
  it('excludes review, not-tested and privileged checks from the denominator', () => {
    const summary = summarizeResults([
      result({ scenarioId: 'a', outcome: 'pass' }),
      result({ scenarioId: 'b', outcome: 'fail', expected: 'deny', actual: 'allow' }),
      result({
        scenarioId: 'c',
        outcome: 'review',
        expected: 'deny',
        actual: 'allow',
        evidence: 'partial',
      }),
      result({ scenarioId: 'd', outcome: 'not-tested', actual: 'not-run', evidence: 'none' }),
      result({
        scenarioId: 'e',
        outcome: 'privileged',
        identityId: 'ops-role',
        actual: 'privileged',
        evidence: 'none',
      }),
    ]);

    expect(summary.pass).toBe(1);
    expect(summary.fail).toBe(1);
    expect(summary.review).toBe(1);
    expect(summary.notTested).toBe(1);
    expect(summary.privileged).toBe(1);
    expect(summary.observed).toBe(3);
    expect(summary.decided).toBe(2);
    expect(summary.agreementPct).toBe(50);
  });

  it('never lowers agreement because a check moved into review', () => {
    const pass = result({ scenarioId: 'a', outcome: 'pass' });
    const fail = result({ scenarioId: 'b', outcome: 'fail', expected: 'deny', actual: 'allow' });
    const review = result({
      scenarioId: 'c',
      outcome: 'review',
      expected: 'deny',
      actual: 'unknown',
      evidence: 'none',
    });

    expect(summarizeResults([pass, fail]).agreementPct).toBe(50);
    expect(summarizeResults([pass, fail, review]).agreementPct).toBe(50);
  });

  it('reports 100 when every decided check passes even with open reviews', () => {
    const summary = summarizeResults([
      result({ outcome: 'pass' }),
      result({ scenarioId: 'b', outcome: 'review', expected: 'deny', actual: 'unknown' }),
    ]);
    expect(summary.decided).toBe(1);
    expect(summary.agreementPct).toBe(100);
  });

  it('reports a safe zero when nothing is decided', () => {
    const summary = summarizeResults([
      result({ outcome: 'review', actual: 'unknown', evidence: 'none' }),
      result({ scenarioId: 'b', outcome: 'not-tested', actual: 'not-run', evidence: 'none' }),
      result({ scenarioId: 'c', outcome: 'privileged', actual: 'privileged', evidence: 'none' }),
    ]);
    expect(summary.decided).toBe(0);
    expect(summary.agreementPct).toBe(0);

    const empty = summarizeResults([]);
    expect(empty.decided).toBe(0);
    expect(empty.agreementPct).toBe(0);
  });

  it('classifies results through the same rule used for scenarios', () => {
    expect(classifyResult(result({ outcome: 'review', actual: 'unknown' }), 'authenticated')).toBe(
      'review',
    );
  });
});

describe('deterministic demo engine', () => {
  const customScenario = scenarioFor();

  it('produces the same observation for the same scenario', () => {
    expect(simulateObservation(customScenario, 'authenticated')).toEqual(
      simulateObservation(customScenario, 'authenticated'),
    );
    expect(hashString('a')).toBe(hashString('a'));
  });

  it('keeps an authored fixture observation instead of simulating over it', () => {
    const fixture = scenarioFor({ origin: 'fixture', actual: 'deny', evidence: 'strong' });
    const observation = simulateObservation(fixture, 'authenticated');
    expect(observation.actual).toBe('deny');
    expect(observation.evidence).toBe('strong');
    expect(observation.provenance.source).toBe('demo-fixture');
    expect(observation.provenance.simulated).toBe(true);
  });

  it('marks privileged checks by identity kind, not by identity id', () => {
    const observation = simulateObservation(
      { ...customScenario, identityId: 'ops-role' },
      'privileged',
    );
    expect(observation.actual).toBe('privileged');
    expect(observation.evidence).toBe('none');
    expect(observation.provenance).toBe(PRIVILEGED_OBSERVATION_PROVENANCE);
  });

  it('treats every privileged identity specially', () => {
    for (const identityId of ['service-role', 'ops-role', 'platform-admin']) {
      const observation = simulateObservation({ ...customScenario, identityId }, 'privileged');
      expect(observation.actual).toBe('privileged');
      expect(toScenarioResult({ ...customScenario, ...observation }, 'privileged').outcome).toBe(
        'privileged',
      );
    }
  });

  it('does not treat the service-role id as privileged without the kind', () => {
    const observation = simulateObservation(
      { ...customScenario, identityId: 'service-role' },
      'authenticated',
    );
    expect(observation.actual).not.toBe('privileged');
  });

  it('never simulates a pass from an authored unknown observation', () => {
    const fixture = scenarioFor({ origin: 'fixture', actual: 'unknown', evidence: 'none' });
    const observation = simulateObservation(fixture, 'authenticated');
    expect(observation.actual).toBe('unknown');
    expect(toScenarioResult({ ...fixture, ...observation }, 'authenticated').outcome).toBe(
      'review',
    );
  });

  it('creates a running demo run with one result per scenario', () => {
    const prepared = prepareDemoRun({
      runId: 'RUN-0099',
      projectId: 'proj-commerce',
      suiteId: 'suite-orbit',
      scenarios: [customScenario],
      identityKinds: { 'user-b': 'authenticated' },
    });
    expect(prepared.run.status).toBe('running');
    expect(prepared.run.results).toHaveLength(1);
    expect(prepared.scenarios[0].actual).not.toBe('not-run');
    expect(prepared.run.note).toContain('DEMO');
    expect(prepared.run.results[0].provenance.simulated).toBe(true);
    expect(prepared.run.provenance.databaseContacted).toBe(false);
    expect('durationMs' in prepared.run).toBe(false);
  });
});

function scenarioFor(
  overrides: Partial<Pick<Scenario, 'origin' | 'actual' | 'evidence'>> = {},
): Scenario {
  return {
    id: 'custom-1',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'not-run',
    evidence: 'none',
    rationale: '',
    evidenceNotes: '',
    origin: 'created',
    createdAt: '2026-11-16T10:00:00.000Z',
    flagged: false,
    observation: DEMO_SIMULATION_PROVENANCE,
    ...overrides,
  };
}
