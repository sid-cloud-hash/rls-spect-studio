import { describe, expect, it } from 'vitest';
import { createInitialState, IDENTITY_KINDS } from '../data/fixtures';
import { summarizeResults, toScenarioResult } from './classify';
import { buildReportDocument, reportFileName } from './report';
import type { Run, Scenario } from './types';

const createdAt = '2026-11-16T00:00:00.000Z';
const generatedAt = new Date('2026-11-16T12:00:00.000Z');

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    id: 'scenario-report-1',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'allow',
    evidence: 'strong',
    rationale: 'A customer must not read another customer order.',
    evidenceNotes: 'Strong trace.',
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

function runWith(scenarios: Scenario[]): Run {
  const results = scenarios.map((item) =>
    toScenarioResult(item, IDENTITY_KINDS[item.identityId] ?? 'authenticated'),
  );
  return {
    id: 'RUN-0100',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    status: 'complete',
    startedAt: createdAt,
    results,
    note: 'DEMO — simulated.',
    executionMode: 'demo-simulation',
    provenance: {
      origin: 'deterministic-demo-simulator',
      description: 'Seeded locally. No database was contacted.',
      databaseContacted: false,
    },
  };
}

function render(run: Run): string {
  return buildReportDocument({ run, preparedBy: 'Mira Chen', generatedAt });
}

describe('report generation', () => {
  it('names itself as a simulated demo report', () => {
    const markup = render(runWith([scenario()]));
    expect(markup).toContain('DEMO · SIMULATED DATA');
    expect(markup).toContain('Simulated report.');
    expect(markup).toContain('No database was contacted.');
  });

  it('locks the export down with a CSP and no referrer', () => {
    const markup = render(runWith([scenario()]));
    expect(markup).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`,
    );
    expect(markup).toContain('<meta name="referrer" content="no-referrer">');
  });

  it('uses decided checks for agreement and states the definition', () => {
    const run = runWith([
      scenario({ id: 'p', actual: 'deny', evidence: 'strong', expected: 'deny' }),
      scenario({ id: 'f', actual: 'allow', evidence: 'strong', expected: 'deny' }),
      scenario({ id: 'r', actual: 'unknown', evidence: 'none', expected: 'deny' }),
    ]);
    const summary = summarizeResults(run.results);
    const markup = render(run);

    expect(summary.decided).toBe(2);
    expect(summary.agreementPct).toBe(50);
    expect(markup).toContain('<strong>50%</strong><span>of decided checks agree</span>');
    expect(markup).toContain('Agreement is pass ÷ (pass + mismatch) over decided checks.');
    expect(markup).toContain('Review items remain unconfirmed');
  });

  it('shows a dash when nothing is decided', () => {
    const markup = render(
      runWith([scenario({ actual: 'unknown', evidence: 'none', expected: 'deny' })]),
    );
    expect(markup).toContain('<strong>—</strong>');
    expect(markup).not.toContain('<strong>0%</strong>');
  });

  it('reports provenance for every row and never claims observed data', () => {
    const markup = render(runWith([scenario()]));
    expect(markup).toContain('Simulated demo');
    expect(markup).toContain('<th>Provenance</th>');
    expect(markup).toContain('(simulated)');
  });

  it('does not invent a measured runtime', () => {
    const markup = render(runWith([scenario()]));
    expect(markup).toContain('Not measured in demo mode');
    expect(markup).not.toContain('Recorded duration');
  });

  it('escapes user-supplied text', () => {
    const markup = render(
      runWith([
        scenario({
          rationale: '<script>alert("x")</script>',
          evidenceNotes: '<img src=x onerror=alert(1)>',
        }),
      ]),
    );
    expect(markup).not.toContain('<script>alert');
    expect(markup).not.toContain('<img src=x');
    expect(markup).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('can omit the review queue without changing the results table', () => {
    const run = runWith([scenario()]);
    const markup = buildReportDocument({
      run,
      preparedBy: 'Mira Chen',
      generatedAt,
      includeReviewQueue: false,
    });
    expect(markup).not.toContain('Review queue</h2>');
    expect(markup).toContain('Results by scenario');
  });

  it('keeps the demo report file name stable and dated', () => {
    expect(reportFileName(runWith([scenario()]))).toMatch(
      /^rls-spect-demo-report-RUN-0100-\d{4}-\d{2}-\d{2}\.html$/,
    );
  });

  it('renders a fixture run without throwing', () => {
    const run = createInitialState().runs[0];
    const markup = render(run);
    expect(markup).toContain(run.id);
    expect(markup).toContain('Results by scenario');
  });
});
