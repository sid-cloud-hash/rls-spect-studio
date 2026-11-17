import type {
  EvidenceTier,
  ExpectedResult,
  IdentityKind,
  MatrixCellState,
  ObservationSource,
  ObservedResult,
  Outcome,
  RunSummary,
  Scenario,
  ScenarioResult,
} from './types';

export interface ClassificationInput {
  identityKind: IdentityKind;
  expected: ExpectedResult;
  actual: ObservedResult;
  evidence: EvidenceTier;
}

/**
 * Demo-only test classification. An unknown observation or absent evidence can
 * never produce a pass. A mismatch is only a failing test when evidence is
 * strong; partial evidence asks for human review.
 */
export function classifyScenario({
  identityKind,
  expected,
  actual,
  evidence,
}: ClassificationInput): Outcome {
  if (identityKind === 'privileged' || actual === 'privileged') return 'privileged';
  if (actual === 'not-run') return 'not-tested';
  if (actual === 'unknown' || evidence === 'none') return 'review';
  if (actual === expected) return 'pass';
  return evidence === 'strong' ? 'fail' : 'review';
}

export function classifyResult(result: ScenarioResult, identityKind: IdentityKind): Outcome {
  return classifyScenario({
    identityKind,
    expected: result.expected,
    actual: result.actual,
    evidence: result.evidence,
  });
}

export function toScenarioResult(scenario: Scenario, identityKind: IdentityKind): ScenarioResult {
  return {
    scenarioId: scenario.id,
    table: scenario.table,
    operation: scenario.operation,
    identityId: scenario.identityId,
    expected: scenario.expected,
    actual: scenario.actual,
    evidence: scenario.evidence,
    rationale: scenario.rationale,
    evidenceNotes: scenario.evidenceNotes,
    outcome: classifyScenario({
      identityKind,
      expected: scenario.expected,
      actual: scenario.actual,
      evidence: scenario.evidence,
    }),
    flagged: scenario.flagged,
    provenance: scenario.observation,
  };
}

export function cellStateForScenario(
  outcome: Outcome,
  expected: ExpectedResult,
): MatrixCellState {
  switch (outcome) {
    case 'fail':
      return 'mismatch';
    case 'review':
      return 'review';
    case 'not-tested':
      return 'untested';
    case 'privileged':
      return 'privileged';
    default:
      return expected === 'allow' ? 'allowed' : 'denied';
  }
}

export function summarizeResults(results: ScenarioResult[]): RunSummary {
  const summary: RunSummary = {
    pass: 0,
    fail: 0,
    review: 0,
    notTested: 0,
    privileged: 0,
    observed: 0,
    decided: 0,
    agreementPct: 0,
    total: results.length,
  };

  for (const result of results) {
    if (result.outcome === 'pass') summary.pass += 1;
    else if (result.outcome === 'fail') summary.fail += 1;
    else if (result.outcome === 'review') summary.review += 1;
    else if (result.outcome === 'not-tested') summary.notTested += 1;
    else summary.privileged += 1;
  }

  summary.observed = summary.pass + summary.fail + summary.review;
  summary.decided = summary.pass + summary.fail;
  summary.agreementPct =
    summary.decided > 0 ? Math.round((summary.pass / summary.decided) * 100) : 0;
  return summary;
}

export const outcomeLabels: Record<Outcome, string> = {
  pass: 'Agrees with intent',
  fail: 'Mismatch',
  review: 'Needs review',
  'not-tested': 'Not tested',
  privileged: 'Privileged · N/A',
};

export const outcomeShortLabels: Record<Outcome, string> = {
  pass: 'Agrees',
  fail: 'Mismatch',
  review: 'Review',
  'not-tested': 'Not tested',
  privileged: 'Privileged',
};

export const matrixStateLabels: Record<MatrixCellState, string> = {
  allowed: 'Allowed',
  denied: 'Denied',
  mismatch: 'Mismatch',
  review: 'Review',
  untested: 'Untested',
  privileged: 'Privileged',
};

export const evidenceLabels: Record<EvidenceTier, string> = {
  strong: 'Strong trace',
  partial: 'Partial trace',
  none: 'No trace',
};

export const observedLabels: Record<ObservedResult, string> = {
  allow: 'Allowed',
  deny: 'Denied',
  unknown: 'Unknown',
  'not-run': 'Not run',
  privileged: 'Privileged (RLS bypassed)',
};

export const expectedLabels: Record<ExpectedResult, string> = {
  allow: 'Allow',
  deny: 'Deny',
};

export const observationSourceLabels: Record<ObservationSource, string> = {
  'demo-simulation': 'Simulated demo',
  'demo-fixture': 'Demo fixture',
  imported: 'Imported output',
  observed: 'Observed run',
};
