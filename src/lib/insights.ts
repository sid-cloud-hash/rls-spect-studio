import type { EvidenceScenarioRecord, ExecutionEvidence, Operation } from './types';

export type InsightSeverity = 'info' | 'warning' | 'critical';

export type InsightKind =
  | 'failed-assertion'
  | 'missing-assertion'
  | 'unmatched-assertion'
  | 'grouping'
  | 'environment'
  | 'next-step';

export interface ExecutionInsight {
  id: string;
  kind: InsightKind;
  severity: InsightSeverity;
  title: string;
  body: string;
  scenarioIds: string[];
  /** Suggested SQL only. Never executed and never written over evidence. */
  suggestionSql: string | null;
  confidence: 'high' | 'medium' | 'low';
  basis: 'deterministic';
  disclaimer: string;
}

export interface InsightContext {
  evidence: ExecutionEvidence;
}

/**
 * Provider seam for future AI assistance. Implementations must return
 * suggestions only; they may never mutate evidence or scenario records.
 */
export interface InsightsProvider {
  readonly id: string;
  readonly label: string;
  readonly requiresNetwork: boolean;
  generate(context: InsightContext): Promise<ExecutionInsight[]>;
}

export const INSIGHT_DISCLAIMER =
  'Suggestion only, generated deterministically from the recorded evidence. It is not a verified fix and does not replace reviewing the policy.';

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function qualifiedTable(table: string): string {
  const parts = table.split('.');
  if (parts.length === 1 && parts[0]) return quoteIdent(parts[0]);
  if (parts.length === 2 && parts[0] && parts[1]) return `${quoteIdent(parts[0])}.${quoteIdent(parts[1])}`;
  // "a"."b.c" and "a.b"."c" share the display name a.b.c: never guess the split.
  return '<schema>.<table>';
}

function operationSql(table: string, operation: Operation, expected: 'allow' | 'deny'): string {
  const target = qualifiedTable(table);
  const header = [
    '-- Suggestion only. Review the schema and existing policies before running.',
    '-- Replace <owner_column>, <policy_name> and any <schema>.<table> placeholder with real values from your migrations.',
  ];
  if (expected === 'deny') {
    return [
      ...header,
      `alter table ${target} enable row level security;`,
      `-- Tighten the policy that currently allows this ${operation.toLowerCase()}:`,
      `drop policy if exists <policy_name> on ${target};`,
      `create policy <policy_name> on ${target}`,
      operation === 'INSERT'
        ? `  for insert to authenticated\n  with check (<owner_column> = (select auth.uid()));`
        : operation === 'UPDATE'
          ? `  for update to authenticated\n  using (<owner_column> = (select auth.uid()))\n  with check (<owner_column> = (select auth.uid()));`
          : operation === 'DELETE'
            ? `  for delete to authenticated\n  using (<owner_column> = (select auth.uid()));`
            : `  for select to authenticated\n  using (<owner_column> = (select auth.uid()));`,
    ].join('\n');
  }
  return [
    ...header,
    `alter table ${target} enable row level security;`,
    `-- Add or widen the policy for this ${operation.toLowerCase()}:`,
    `create policy <policy_name> on ${target}`,
    operation === 'INSERT'
      ? `  for insert to authenticated\n  with check (<owner_column> = (select auth.uid()));`
      : operation === 'UPDATE'
        ? `  for update to authenticated\n  using (<owner_column> = (select auth.uid()))\n  with check (<owner_column> = (select auth.uid()));`
        : operation === 'DELETE'
          ? `  for delete to authenticated\n  using (<owner_column> = (select auth.uid()));`
          : `  for select to authenticated\n  using (<owner_column> = (select auth.uid()));`,
  ].join('\n');
}

function failureInsight(record: EvidenceScenarioRecord, index: number): ExecutionInsight {
  const expectsDeny = record.expected === 'deny';
  const verb = record.operation.toLowerCase();
  const title = expectsDeny
    ? `${record.table} · ${record.operation} was allowed but expected to be denied`
    : `${record.table} · ${record.operation} was denied but expected to be allowed`;
  const body = expectsDeny
    ? `The assertion for ${record.scenarioId} failed: the acting identity could ${verb} despite an authored denial. This usually means a policy is broader than intended, a USING/WITH CHECK predicate references the wrong column, or an additional permissive policy also matches.`
    : `The assertion for ${record.scenarioId} failed: the acting identity could not ${verb} the expected row. Common causes are a missing policy for this operation, a predicate that references the wrong owner column, RLS not enabled for the table, or a missing grant to the authenticated role.`;
  return {
    id: `failure-${index}`,
    kind: 'failed-assertion',
    severity: 'critical',
    title,
    body,
    scenarioIds: [record.scenarioId],
    suggestionSql: operationSql(record.table, record.operation, record.expected),
    confidence: 'medium',
    basis: 'deterministic',
    disclaimer: INSIGHT_DISCLAIMER,
  };
}

/**
 * Deterministic explanations and suggestions built only from recorded
 * evidence. Output is advisory and kept separate from results.
 */
export const deterministicInsightsProvider: InsightsProvider = {
  id: 'deterministic-v1',
  label: 'Deterministic rule engine',
  requiresNetwork: false,
  async generate({ evidence }: InsightContext): Promise<ExecutionInsight[]> {
    const insights: ExecutionInsight[] = [];
    const failed = evidence.records.filter((record) => record.status === 'failed');
    failed.forEach((record, index) => insights.push(failureInsight(record, index)));

    const missing = evidence.records.filter((record) => record.status === 'missing');
    if (missing.length > 0) {
      insights.push({
        id: 'missing-scenarios',
        kind: 'missing-assertion',
        severity: 'warning',
        title: `${missing.length} authored scenario${missing.length === 1 ? '' : 's'} have no assertion`,
        body: `The artifact does not include: ${missing
          .slice(0, 6)
          .map((record) => record.scenarioId)
          .join(', ')}${missing.length > 6 ? ', …' : ''}. The run is partial; regenerate the pack for this suite and re-import the complete output.`,
        scenarioIds: missing.map((record) => record.scenarioId),
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    const unknown = evidence.assertions.filter((assertion) => assertion.match === 'unknown-id');
    if (unknown.length > 0) {
      insights.push({
        id: 'unknown-scenario-ids',
        kind: 'unmatched-assertion',
        severity: 'warning',
        title: `${unknown.length} assertion${unknown.length === 1 ? '' : 's'} reference unknown scenario ids`,
        body: `The output mentions ${Array.from(new Set(unknown.map((assertion) => assertion.scenarioId)))
          .slice(0, 6)
          .join(', ')}. Those ids are not part of the selected suite, so they were not matched. Check that the artifact was produced from this suite's generated pack.`,
        scenarioIds: unknown
          .map((assertion) => assertion.scenarioId)
          .filter((id): id is string => Boolean(id)),
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    const ambiguous = evidence.assertions.filter((assertion) => assertion.match === 'ambiguous');
    if (ambiguous.length > 0) {
      insights.push({
        id: 'ambiguous-scenario-ids',
        kind: 'unmatched-assertion',
        severity: 'warning',
        title: 'Duplicate scenario ids require manual review',
        body: 'One scenario id appears in more than one assertion. Assertions are never assigned by guessing; review the raw output and decide which result is authoritative.',
        scenarioIds: ambiguous
          .map((assertion) => assertion.scenarioId)
          .filter((id): id is string => id !== null),
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    const unlisted = evidence.assertions.filter((assertion) => assertion.match === 'unlisted');
    if (unlisted.length > 0) {
      insights.push({
        id: 'unlisted-assertions',
        kind: 'unmatched-assertion',
        severity: 'warning',
        title: `${unlisted.length} assertion${unlisted.length === 1 ? '' : 's'} cannot be attributed`,
        body: 'These assertions do not carry a “Scenario <id>:” description, so they were not matched to authored intent. They are excluded from scenario evidence.',
        scenarioIds: [],
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    const byTable = new Map<string, number>();
    for (const record of failed) byTable.set(record.table, (byTable.get(record.table) ?? 0) + 1);
    for (const [table, count] of byTable) {
      if (count < 2) continue;
      insights.push({
        id: `group-${table}`,
        kind: 'grouping',
        severity: 'warning',
        title: `${count} failures on ${table}`,
        body: `Multiple operations on ${table} disagreed with intent. Review every policy that targets this table together before changing one; a single broad policy can explain several failures.`,
        scenarioIds: failed.filter((record) => record.table === table).map((record) => record.scenarioId),
        suggestionSql: null,
        confidence: 'medium',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    const env = evidence.environment;
    if (!env.postgresVersion || !env.pgtapVersion || !env.supabaseCliVersion) {
      insights.push({
        id: 'environment-gaps',
        kind: 'environment',
        severity: 'info',
        title: 'Execution environment is only partially recorded',
        body: 'At least one of the Supabase CLI, PostgreSQL or pgTAP versions is missing. Version drift can change assertion behaviour. Record these versions in the artifact header before relying on the evidence.',
        scenarioIds: [],
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    if (evidence.status === 'passed') {
      insights.push({
        id: 'scope-reminder',
        kind: 'next-step',
        severity: 'info',
        title: 'This run covers only the generated assertions',
        body: 'A pass means the authored scenarios agreed with observed behaviour for this pack. It does not certify the database, cover untested tables, or replace a broader review.',
        scenarioIds: [],
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    } else if (evidence.status === 'failed' || evidence.status === 'incomplete') {
      insights.push({
        id: 'review-reminder',
        kind: 'next-step',
        severity: 'info',
        title: 'Investigate, then rerun the pack',
        body: 'Treat failures as questions for investigation, not confirmed vulnerabilities. Fix the policy or the expectation, regenerate the pack if scenario ids change, rerun locally, and import the new artifact.',
        scenarioIds: [],
        suggestionSql: null,
        confidence: 'high',
        basis: 'deterministic',
        disclaimer: INSIGHT_DISCLAIMER,
      });
    }

    return insights.slice(0, 12);
  },
};

export async function generateInsights(
  evidence: ExecutionEvidence,
  provider: InsightsProvider = deterministicInsightsProvider,
): Promise<ExecutionInsight[]> {
  return provider.generate({ evidence });
}
