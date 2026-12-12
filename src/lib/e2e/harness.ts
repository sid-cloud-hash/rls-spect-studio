import { IDENTITIES } from '../../data/fixtures';
import { generateTestPack, type TestPackResult } from '../pgtap';
import { parseMigrationFiles } from '../sqlImport';
import type { Project, Scenario, Suite } from '../types';

export const E2E_CREATED_AT = '2026-11-17T00:00:00.000Z';

export interface E2eCase {
  readonly key: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K';
  readonly table?: 'public.tasks' | 'public.events';
  readonly operation: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
  readonly identityId: 'user-a' | 'user-b' | 'anon';
  readonly expected: 'allow' | 'deny';
  readonly title: string;
}

/**
 * The ownership and anonymous-access cases for the disposable local harness, including
 * one INSERT against a partitioned table with a leaf partition.
 * The SQL is generated from these definitions by the real generateTestPack().
 */
export const E2E_CASES: readonly E2eCase[] = [
  {
    key: 'A',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'allow',
    title: 'U-A reads its own row.',
  },
  {
    key: 'B',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    title: 'U-B cannot read a U-A row.',
  },
  {
    key: 'C',
    operation: 'INSERT',
    identityId: 'user-a',
    expected: 'allow',
    title: 'U-A inserts a row it owns.',
  },
  {
    key: 'D',
    operation: 'INSERT',
    identityId: 'user-b',
    expected: 'deny',
    title: 'U-B cannot insert a row owned by U-A.',
  },
  {
    key: 'E',
    operation: 'UPDATE',
    identityId: 'user-a',
    expected: 'allow',
    title: 'U-A updates its own row.',
  },
  {
    key: 'F',
    operation: 'UPDATE',
    identityId: 'user-b',
    expected: 'deny',
    title: 'U-B cannot update a U-A row.',
  },
  {
    key: 'G',
    operation: 'DELETE',
    identityId: 'user-b',
    expected: 'deny',
    title: 'U-B cannot delete a U-A row.',
  },
  {
    key: 'H',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'deny',
    title: 'anon cannot read a U-A row.',
  },
  {
    key: 'I',
    operation: 'INSERT',
    identityId: 'anon',
    expected: 'deny',
    title: 'anon cannot insert a row owned by U-A.',
  },
  {
    key: 'J',
    operation: 'DELETE',
    identityId: 'user-a',
    expected: 'allow',
    title: 'U-A deletes its own row (rolled back inside the check).',
  },
  {
    key: 'K',
    table: 'public.events',
    operation: 'INSERT',
    identityId: 'user-a',
    expected: 'allow',
    title: 'U-A inserts a row it owns into a partitioned table.',
  },
];

const SCENARIO_OBSERVATION = {
  source: 'imported' as const,
  simulated: false,
  description:
    'Scenario authored in src/lib/e2e/harness.ts for the disposable local pgTAP run. Not a demo simulation.',
};

export interface E2eHarness {
  project: Project;
  suite: Suite;
  scenarios: Scenario[];
  pack: TestPackResult;
}

export interface E2eFixture {
  name: string;
  text: string;
}

export function buildE2eHarness(fixture: E2eFixture | readonly E2eFixture[]): E2eHarness {
  const fixtures = (
    Array.isArray(fixture) ? fixture : [fixture]
  ) as readonly E2eFixture[];
  const parsed = parseMigrationFiles(
    fixtures.map((item) => ({ name: item.name, size: item.text.length, text: item.text })),
  );
  if (!parsed.inventory) throw new Error(`the SQL fixture did not parse: ${parsed.errors.join(' ')}`);
  const inventory = { ...parsed.inventory, importedAt: E2E_CREATED_AT };

  const project: Project = {
    id: 'proj-e2e-tasks',
    name: 'E2E tasks',
    schema: 'public',
    description:
      'Disposable local harness imported from supabase/migrations for the pgTAP end-to-end check.',
    template: 'imported',
    createdAt: E2E_CREATED_AT,
    tables: inventory.tables.map((table) => ({
      name: table.displayName,
      schema: table.schema,
      columns: table.columns.map((column) => ({ ...column })),
      policyCount: table.policies.length,
      rlsEnabled: table.rls === 'enabled',
      rlsState: table.rls,
      columnsComplete: table.columnsComplete,
      primaryKey: [...table.primaryKey],
    })),
    importedInventory: inventory,
  };

  const suite: Suite = {
    id: 'suite-e2e-tasks',
    projectId: project.id,
    name: 'E2E task isolation',
    description: 'Cross-user ownership and anonymous deny checks executed by supabase test db.',
    createdAt: E2E_CREATED_AT,
  };

  const scenarios: Scenario[] = E2E_CASES.map((item) => ({
    id: `e2e-case-${item.key.toLowerCase()}`,
    projectId: project.id,
    suiteId: suite.id,
    table: item.table ?? 'public.tasks',
    operation: item.operation,
    identityId: item.identityId,
    expected: item.expected,
    actual: 'not-run',
    evidence: 'none',
    rationale: item.title,
    evidenceNotes: 'Defined in src/lib/e2e/harness.ts for the local pgTAP run.',
    origin: 'fixture',
    createdAt: E2E_CREATED_AT,
    flagged: false,
    observation: SCENARIO_OBSERVATION,
  }));

  const pack = generateTestPack({
    project,
    suite,
    identities: IDENTITIES,
    scenarios,
    scenarioIds: scenarios.map((scenario) => scenario.id),
  });

  return { project, suite, scenarios, pack };
}
