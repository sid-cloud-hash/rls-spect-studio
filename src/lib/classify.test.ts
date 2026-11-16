import { describe, expect, it } from 'vitest';
import {
  cellStateForScenario,
  classifyScenario,
  summarizeResults,
} from './classify';
import { hashString, prepareDemoRun, simulateObservation } from './engine';
import type { Scenario } from './types';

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

  it('computes agreement without privileged checks', () => {
    const summary = summarizeResults([
      {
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
      },
      {
        scenarioId: 'b',
        table: 'orders',
        operation: 'SELECT',
        identityId: 'user-b',
        expected: 'deny',
        actual: 'allow',
        evidence: 'partial',
        rationale: '',
        evidenceNotes: '',
        outcome: 'review',
        flagged: false,
      },
      {
        scenarioId: 'c',
        table: 'orders',
        operation: 'SELECT',
        identityId: 'service-role',
        expected: 'allow',
        actual: 'privileged',
        evidence: 'none',
        rationale: '',
        evidenceNotes: '',
        outcome: 'privileged',
        flagged: false,
      },
    ]);

    expect(summary.pass).toBe(1);
    expect(summary.review).toBe(1);
    expect(summary.privileged).toBe(1);
    expect(summary.observed).toBe(2);
    expect(summary.agreementPct).toBe(50);
  });
});

describe('deterministic demo engine', () => {
  const customScenario: Scenario = {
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
  };

  it('produces the same observation for the same scenario', () => {
    expect(simulateObservation(customScenario)).toEqual(simulateObservation(customScenario));
    expect(hashString('a')).toBe(hashString('a'));
  });

  it('marks service-role checks as privileged observations', () => {
    const result = simulateObservation({ ...customScenario, identityId: 'service-role' });
    expect(result.actual).toBe('privileged');
    expect(result.evidence).toBe('none');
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
  });
});
