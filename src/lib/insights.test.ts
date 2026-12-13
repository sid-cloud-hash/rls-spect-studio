import { describe, expect, it } from 'vitest';
import type { Project, Scenario, Suite } from './types';
import { generateInsights, INSIGHT_DISCLAIMER } from './insights';
import { ingestEvidence } from './evidence/engine';

const createdAt = '2026-11-17T08:00:00.000Z';
const now = new Date('2026-11-17T10:00:00.000Z');

function project(): Project {
  return {
    id: 'proj-imported',
    name: 'Imported commerce',
    schema: 'public',
    description: '',
    template: 'imported',
    tables: [],
    createdAt,
  };
}

function suite(): Suite {
  return {
    id: 'suite-imported',
    projectId: 'proj-imported',
    name: 'Imported suite',
    description: '',
    createdAt,
  };
}

function scenario(id: string, overrides: Partial<Scenario> = {}): Scenario {
  return {
    id,
    projectId: 'proj-imported',
    suiteId: 'suite-imported',
    table: 'orders',
    operation: 'UPDATE',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'not-run',
    evidence: 'none',
    rationale: 'Authored check.',
    evidenceNotes: '',
    origin: 'created',
    createdAt,
    flagged: false,
    observation: {
      source: 'demo-simulation',
      simulated: true,
      description: 'Deterministic demo simulation.',
    },
    ...overrides,
  };
}

const SCENARIOS = [
  scenario('scenario-a', { table: 'orders', operation: 'UPDATE' }),
  scenario('scenario-b', { table: 'invoices', operation: 'SELECT' }),
  scenario('scenario-c', { table: 'invoices', operation: 'DELETE' }),
  scenario('scenario-d', { table: 'profiles', operation: 'UPDATE', expected: 'allow' }),
];

async function ingest(text: string) {
  return ingestEvidence({
    fileName: 'run.tap',
    text,
    now,
    pack: null,
    project: project(),
    suite: suite(),
    scenarios: SCENARIOS,
  });
}

describe('deterministic insights', () => {
  it('explains failures with clearly labelled, unexecuted suggestions', async () => {
    const evidence = await ingest(
      [
        '1..2',
        'ok 1 - Scenario scenario-a: own update allowed',
        'not ok 2 - Scenario scenario-b: foreign update denied',
      ].join('\n'),
    );

    const insights = await generateInsights(evidence);
    const failure = insights.find((insight) => insight.kind === 'failed-assertion');

    expect(failure).toBeDefined();
    expect(failure?.severity).toBe('critical');
    expect(failure?.basis).toBe('deterministic');
    expect(failure?.scenarioIds).toEqual(['scenario-b']);
    expect(failure?.suggestionSql).toContain('Suggestion only');
    expect(failure?.suggestionSql).not.toMatch(/^\s*begin;/im);
    expect(failure?.disclaimer).toBe(INSIGHT_DISCLAIMER);
    expect(failure?.disclaimer).toMatch(/not a verified fix/i);
  });

  it('describes failures in the direction of the authored expectation', async () => {
    const denyEvidence = await ingest('1..1\nnot ok 1 - Scenario scenario-b: denial was ignored');
    const denyFailure = (await generateInsights(denyEvidence)).find(
      (insight) => insight.kind === 'failed-assertion',
    );
    expect(denyFailure?.title).toContain('was allowed but expected to be denied');
    expect(denyFailure?.body).toMatch(/could select despite an authored denial/);

    const allowEvidence = await ingest('1..1\nnot ok 1 - Scenario scenario-d: owner blocked');
    const allowFailure = (await generateInsights(allowEvidence)).find(
      (insight) => insight.kind === 'failed-assertion',
    );
    expect(allowFailure?.title).toContain('was denied but expected to be allowed');
    expect(allowFailure?.body).toMatch(/could not update the expected row/);
  });

  it('flags missing authored scenarios and unmatched assertions', async () => {
    const missingEvidence = await ingest('1..1\nok 1 - Scenario scenario-a: only one');
    const missingInsights = await generateInsights(missingEvidence);
    expect(missingInsights.some((insight) => insight.kind === 'missing-assertion')).toBe(true);

    const unknownEvidence = await ingest(
      '1..1\nok 1 - Scenario scenario-from-elsewhere: unknown',
    );
    const unknownInsights = await generateInsights(unknownEvidence);
    expect(unknownInsights.some((insight) => /unknown/i.test(insight.title))).toBe(true);
  });

  it('groups repeated failures by table', async () => {
    const evidence = await ingest(
      [
        '1..3',
        'ok 1 - Scenario scenario-a: x',
        'not ok 2 - Scenario scenario-b: invoice read denied',
        'not ok 3 - Scenario scenario-c: invoice delete denied',
      ].join('\n'),
    );
    const insights = await generateInsights(evidence);
    const grouping = insights.find((insight) => insight.kind === 'grouping');
    expect(grouping).toBeDefined();
    expect(grouping?.title).toContain('invoices');
  });

  it('never mutates recorded evidence', async () => {
    const evidence = await ingest(
      '1..2\nok 1 - Scenario scenario-a: x\nnot ok 2 - Scenario scenario-b: y',
    );
    const snapshot = JSON.stringify(evidence);
    await generateInsights(evidence);
    await generateInsights(evidence);
    expect(JSON.stringify(evidence)).toBe(snapshot);
  });

  it('suggests (select auth.uid()) and never guesses a split for dotted table names', async () => {
    const scenarios = [
      scenario('scenario-x', { table: 'public.orders', operation: 'SELECT' }),
      scenario('scenario-y', { table: 'a.b.c', operation: 'SELECT' }),
    ];
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: '1..2\nnot ok 1 - Scenario scenario-x: x\nnot ok 2 - Scenario scenario-y: y',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios,
    });
    const failures = (await generateInsights(evidence)).filter(
      (insight) => insight.kind === 'failed-assertion',
    );
    const sqlFor = (id: string) =>
      failures.find((insight) => insight.scenarioIds[0] === id)?.suggestionSql ?? '';
    expect(sqlFor('scenario-x')).toContain('alter table "public"."orders" enable row level security;');
    expect(sqlFor('scenario-x')).toContain('using (<owner_column> = (select auth.uid()));');
    expect(sqlFor('scenario-y')).toContain('alter table <schema>.<table> enable row level security;');
    expect(sqlFor('scenario-y')).not.toContain('"b"."c"');
  });
});

