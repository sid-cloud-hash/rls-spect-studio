import type { ImportedInventory, ImportedPolicy, ImportedTable, SourceLocation } from './types';

/**
 * Static review findings derived only from what imported migration files declare.
 *
 * Every finding is a question for review, not proof of a vulnerability: policies
 * created in the dashboard, later migrations, grants and functions are invisible
 * to a static read. Pure and deterministic: the same inventory gives the same list.
 */

export type FindingSeverity = 'high' | 'medium' | 'low';

export type FindingRule =
  | 'rls-off'
  | 'open-write'
  | 'open-insert'
  | 'user-metadata'
  | 'open-read'
  | 'no-policies'
  | 'public-role-write';

export interface StaticFinding {
  id: string;
  rule: FindingRule;
  severity: FindingSeverity;
  table: string;
  policy: string | null;
  location: SourceLocation | null;
  title: string;
  /** Plain-English explanation of why this matters. */
  risk: string;
  /** Plain-English fix. */
  fix: string;
  /** Suggested SQL to review before running. Never executed by the app. */
  suggestionSql: string | null;
}

export const FINDING_SEVERITY_ORDER: readonly FindingSeverity[] = ['high', 'medium', 'low'];

export const FINDING_SEVERITY_LABELS: Record<FindingSeverity, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const FINDING_RULE_CODES: Record<FindingRule, string> = {
  'rls-off': 'RLS-001',
  'open-write': 'RLS-002',
  'open-insert': 'RLS-003',
  'user-metadata': 'RLS-004',
  'open-read': 'RLS-005',
  'no-policies': 'RLS-006',
  'public-role-write': 'RLS-007',
};

const WRITE_COMMANDS = new Set(['INSERT', 'UPDATE', 'DELETE', 'ALL']);

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function qualified(table: Pick<ImportedTable, 'schema' | 'name'>): string {
  return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}

/** True for `true`, `(true)`, ` ( TRUE ) ` and similar always-true expressions. */
export function isAlwaysTrue(expression: string | null): boolean {
  if (expression === null) return false;
  let value = expression.trim().toLowerCase();
  // Peel balanced outer parentheses without a regex over untrusted input.
  while (value.startsWith('(') && value.endsWith(')')) {
    value = value.slice(1, -1).trim();
  }
  return value === 'true';
}

/** Supabase's user_metadata is editable by the signed-in user, so it must not decide access. */
export function readsUserMetadata(expression: string | null): boolean {
  if (expression === null) return false;
  const lower = expression.toLowerCase();
  return lower.includes('user_metadata') || lower.includes('raw_user_meta_data');
}

function includesAnonymous(roles: string[]): boolean {
  return roles.some((role) => role === 'PUBLIC' || role.toLowerCase() === 'anon');
}

/** Columns that reference auth.users, i.e. columns that say which user owns a row. */
function userColumns(table: ImportedTable): string[] {
  return table.foreignKeys
    .filter((key) => key.referencedSchema === 'auth' && key.referencedTable === 'users')
    .flatMap((key) => key.columns);
}

function rolesLabel(roles: string[]): string {
  return roles.includes('PUBLIC') ? 'everyone (no TO clause, so PUBLIC)' : roles.join(', ');
}

function policyFindings(table: ImportedTable, policy: ImportedPolicy): Omit<StaticFinding, 'id'>[] {
  const findings: Omit<StaticFinding, 'id'>[] = [];
  const base = {
    table: table.displayName,
    policy: policy.name,
    location: policy.location,
    suggestionSql: null,
  };
  const permissive = policy.mode === 'PERMISSIVE';
  const write = WRITE_COMMANDS.has(policy.command);
  let flaggedWrite = false;

  if (readsUserMetadata(policy.using) || readsUserMetadata(policy.withCheck)) {
    findings.push({
      ...base,
      rule: 'user-metadata',
      severity: 'high',
      title: `Policy "${policy.name}" trusts user_metadata`,
      risk:
        'Signed-in users can change their own user_metadata through the Supabase client, so a check such as role = admin can be met by anyone who edits their profile.',
      fix: 'Decide access from data users cannot edit: app_metadata set by a trusted server, or a roles table that is itself protected by RLS.',
    });
    flaggedWrite = write;
  }

  if (permissive && write && policy.command !== 'INSERT') {
    const openUsing = isAlwaysTrue(policy.using);
    const openCheck = policy.command !== 'DELETE' && isAlwaysTrue(policy.withCheck);
    if (openUsing || openCheck) {
      const verb = policy.command === 'ALL' ? 'read, change and delete' : policy.command === 'DELETE' ? 'delete' : 'change';
      findings.push({
        ...base,
        rule: 'open-write',
        severity: 'high',
        title: `${policy.command} policy "${policy.name}" allows every row`,
        risk: `Its ${openUsing ? 'USING' : 'WITH CHECK'} clause is always true, so ${rolesLabel(policy.roles)} can ${verb} other people's rows in ${table.displayName}, as far as table grants allow.`,
        fix: `Limit the policy to the row's owner, for example USING (owner_column = (select auth.uid())) with a matching WITH CHECK.`,
      });
      flaggedWrite = true;
    }
  }

  if (permissive && (policy.command === 'INSERT' || policy.command === 'ALL') && isAlwaysTrue(policy.withCheck) && !flaggedWrite) {
    const ownerColumns = userColumns(table);
    findings.push({
      ...base,
      rule: 'open-insert',
      severity: ownerColumns.length > 0 ? 'high' : 'medium',
      title: `INSERT policy "${policy.name}" accepts any row`,
      risk:
        ownerColumns.length > 0
          ? `WITH CHECK (true) lets ${rolesLabel(policy.roles)} insert rows with any values, so a row can claim to belong to another user through ${ownerColumns.join(', ')}.`
          : `WITH CHECK (true) lets ${rolesLabel(policy.roles)} insert rows with any values. That can be intended for something like a public form.`,
      fix:
        ownerColumns.length > 0
          ? `Check the owner column on insert: WITH CHECK (${ownerColumns[0]} = (select auth.uid())).`
          : 'Keep the inserted columns minimal and add rate limiting outside the database if the table takes anonymous input.',
    });
    flaggedWrite = true;
  }

  if (permissive && policy.command === 'SELECT' && isAlwaysTrue(policy.using) && includesAnonymous(policy.roles)) {
    findings.push({
      ...base,
      rule: 'open-read',
      severity: 'low',
      title: `Every row of ${table.displayName} is readable without signing in`,
      risk: 'Anonymous visitors can read every row and every column. That is fine for public data such as published posts, and a leak for anything private.',
      fix: 'Confirm the data is meant to be public. If some columns are private, move them to another table or expose a view with only the public columns.',
    });
  }

  if (permissive && write && !flaggedWrite && policy.roles.includes('PUBLIC')) {
    findings.push({
      ...base,
      rule: 'public-role-write',
      severity: 'low',
      title: `Write policy "${policy.name}" has no TO clause`,
      risk: 'Without TO, the policy applies to every role, including anon. The condition may still block anonymous users, but the intent is not stated and the policy is evaluated for every request.',
      fix: 'State the role the policy is for, usually authenticated.',
      suggestionSql: `ALTER POLICY ${quoteIdent(policy.name)} ON ${qualified(table)} TO authenticated;`,
    });
  }

  return findings;
}

function tableFindings(table: ImportedTable): Omit<StaticFinding, 'id'>[] {
  if (!table.definedInFiles) return [];
  const findings: Omit<StaticFinding, 'id'>[] = [];
  if (table.rls !== 'enabled') {
    const exposed = table.schema === 'public';
    findings.push({
      rule: 'rls-off',
      severity: exposed ? 'high' : 'medium',
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? table.locations[0] ?? null,
      title: `Row level security is ${table.rls === 'disabled' ? 'disabled' : 'never enabled'} on ${table.displayName}`,
      risk: exposed
        ? "Tables in the public schema are reachable through Supabase's API. Without RLS, anyone holding the project's public anon key can read and change every row, as far as table grants allow."
        : `Without RLS, any role with grants on ${table.displayName} reaches every row. This matters if the ${table.schema} schema is exposed through the API.`,
      fix: 'Enable row level security, then add policies for each operation the app needs.',
      suggestionSql: `ALTER TABLE ${qualified(table)} ENABLE ROW LEVEL SECURITY;`,
    });
  } else if (table.policies.length === 0) {
    findings.push({
      rule: 'no-policies',
      severity: 'low',
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? null,
      title: `${table.displayName} has RLS on but no policies`,
      risk: 'With no policies, anon and authenticated users are denied everything. That is a safe default, but if the app expects to read this table, it will silently get no rows.',
      fix: 'If only server code (service role) uses this table, document that. Otherwise add the policies the app needs.',
      suggestionSql: null,
    });
  }
  return findings;
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function severityRank(severity: FindingSeverity): number {
  return FINDING_SEVERITY_ORDER.indexOf(severity);
}

export function findStaticRisks(inventory: ImportedInventory): StaticFinding[] {
  const raw: Omit<StaticFinding, 'id'>[] = [];
  for (const table of inventory.tables) {
    raw.push(...tableFindings(table));
    for (const policy of table.policies) raw.push(...policyFindings(table, policy));
  }
  raw.sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      compareText(a.table, b.table) ||
      compareText(FINDING_RULE_CODES[a.rule], FINDING_RULE_CODES[b.rule]) ||
      compareText(a.policy ?? '', b.policy ?? ''),
  );
  return raw.map((finding, index) => ({ ...finding, id: `F-${String(index + 1).padStart(2, '0')}` }));
}

export function countBySeverity(findings: StaticFinding[]): Record<FindingSeverity, number> {
  const counts: Record<FindingSeverity, number> = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}
