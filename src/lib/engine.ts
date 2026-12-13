import { toScenarioResult } from './classify';
import type {
  IdentityKind,
  ObservationProvenance,
  ObservedResult,
  Run,
  RunProvenance,
  Scenario,
} from './types';

export const DEMO_RUN_PROVENANCE: RunProvenance = {
  origin: 'deterministic-demo-simulator',
  description:
    'Seeded deterministically in this browser from fictional fixtures. No database, SQL, credential or network request was involved.',
  databaseContacted: false,
};

export const DEMO_SIMULATION_PROVENANCE: ObservationProvenance = {
  source: 'demo-simulation',
  simulated: true,
  description:
    'Deterministic demo simulation. No database, SQL, credential or network request was involved.',
};

export const DEMO_FIXTURE_PROVENANCE: ObservationProvenance = {
  source: 'demo-fixture',
  simulated: true,
  description: 'Authored demo fixture observation. Not produced by a database or pgTAP run.',
};

export const PRIVILEGED_OBSERVATION_PROVENANCE: ObservationProvenance = {
  source: 'demo-simulation',
  simulated: true,
  description:
    'Privileged identity simulated for context. Service roles bypass RLS and are never scored as a user result.',
};

/** FNV-1a — small, stable, dependency-free seed for deterministic demo outcomes. */
export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export interface SimulatedObservation {
  actual: ObservedResult;
  evidence: Scenario['evidence'];
  provenance: ObservationProvenance;
}

/**
 * Deterministic, local-only observation for the demo. Observed fixture traces
 * stay as authored; unobserved checks receive a reproducible simulated trace.
 * Unknown observations never carry evidence. Privilege is decided by the
 * identity kind, never by an identity ID.
 */
export function simulateObservation(
  scenario: Scenario,
  identityKind: IdentityKind,
): SimulatedObservation {
  if (identityKind === 'privileged') {
    return {
      actual: 'privileged',
      evidence: 'none',
      provenance: PRIVILEGED_OBSERVATION_PROVENANCE,
    };
  }

  if (scenario.origin === 'fixture' && scenario.actual !== 'not-run') {
    return {
      actual: scenario.actual,
      evidence: scenario.evidence,
      provenance: DEMO_FIXTURE_PROVENANCE,
    };
  }

  const seed = hashString(
    `${scenario.id}|${scenario.table}|${scenario.operation}|${scenario.identityId}`,
  );
  const roll = seed % 100;
  let actual: ObservedResult;
  if (roll < 66) actual = scenario.expected;
  else if (roll < 82) actual = 'unknown';
  else actual = scenario.expected === 'allow' ? 'deny' : 'allow';

  const evidence: Scenario['evidence'] =
    actual === 'unknown' ? 'none' : seed % 4 === 0 ? 'partial' : 'strong';

  return { actual, evidence, provenance: DEMO_SIMULATION_PROVENANCE };
}

export interface PreparedRun {
  run: Run;
  scenarios: Scenario[];
}

export function prepareDemoRun(input: {
  runId: string;
  projectId: string;
  suiteId: string;
  scenarios: Scenario[];
  identityKinds: Partial<Record<string, IdentityKind>>;
}): PreparedRun {
  const updatedScenarios = input.scenarios.map((scenario) => {
    const identityKind = input.identityKinds[scenario.identityId] ?? 'authenticated';
    const observation = simulateObservation(scenario, identityKind);
    return { ...scenario, ...observation };
  });

  const results = updatedScenarios.map((scenario) =>
    toScenarioResult(scenario, input.identityKinds[scenario.identityId] ?? 'authenticated'),
  );

  return {
    run: {
      id: input.runId,
      projectId: input.projectId,
      suiteId: input.suiteId,
      status: 'running',
      startedAt: new Date().toISOString(),
      results,
      note: 'DEMO — simulated policy observations generated in this browser. No database was queried.',
      executionMode: 'demo-simulation',
      provenance: DEMO_RUN_PROVENANCE,
    },
    scenarios: updatedScenarios,
  };
}
