import type { ImportedInventory, ImportedPolicy, ImportedTable, ImportedView, SourceLocation } from './types';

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
  | 'public-role-write'
  | 'view-bypass';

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
  'view-bypass': 'RLS-008',
};

const WRITE_COMMANDS = new Set(['INSERT', 'UPDATE', 'DELETE', 'ALL']);

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function qualified(table: Pick<ImportedTable, 'schema' | 'name'>): string {
  return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}

/** Lowercases and peels balanced outer parentheses without a regex over untrusted input. */
function peel(expression: string): string {
  let value = expression.trim().toLowerCase();
  while (value.startsWith('(') && value.endsWith(')')) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

const ALWAYS_TRUE = new Set(['true', '1 = 1', '1=1', "'true'::boolean", 'true::boolean', "'t'::boolean"]);

/** True for `true`, `(true)`, `1 = 1`, `'true'::boolean` and similar always-true expressions. */
export function isAlwaysTrue(expression: string | null): boolean {
  if (expression === null) return false;
  return ALWAYS_TRUE.has(peel(expression));
}

const SIGNED_IN_ONLY = new Set([
  'auth.uid() is not null',
  '(select auth.uid()) is not null',
  "auth.role() = 'authenticated'",
  "(select auth.role()) = 'authenticated'",
  "auth.jwt() ->> 'role' = 'authenticated'",
]);

/** True for checks that only ask whether someone is signed in, such as `auth.uid() IS NOT NULL`. */
export function isSignedInOnly(expression: string | null): boolean {
  if (expression === null) return false;
  return SIGNED_IN_ONLY.has(peel(expression));
}

/** Always true, or only true for "anyone signed in": either way it does not tie a row to a user. */
function isOpen(expression: string | null): boolean {
  return isAlwaysTrue(expression) || isSignedInOnly(expression);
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

/** Roles that bypass RLS anyway, so a policy for them alone grants nothing extra. */
const PRIVILEGED_ROLES = new Set(['service_role', 'postgres', 'supabase_admin']);

function onlyPrivileged(roles: string[]): boolean {
  return roles.length > 0 && roles.every((role) => PRIVILEGED_ROLES.has(role.toLowerCase()));
}

function rolesCovered(restrictive: string[], permissive: string[]): boolean {
  if (restrictive.includes('PUBLIC')) return true;
  return !permissive.includes('PUBLIC') && permissive.every((role) => restrictive.includes(role));
}

/**
 * A restrictive policy is ANDed with every permissive one for the same command and roles,
 * so a restrictive owner check closes an open permissive policy.
 */
function narrowedByRestrictive(table: ImportedTable, policy: ImportedPolicy): boolean {
  return table.policies.some(
    (other) =>
      other.mode === 'RESTRICTIVE' &&
      (other.command === policy.command || other.command === 'ALL') &&
      rolesCovered(other.roles, policy.roles) &&
      (other.using !== null || other.withCheck !== null) &&
      !isOpen(other.using) &&
      !isOpen(other.withCheck),
  );
}

function whoLabel(policy: ImportedPolicy, expression: string | null): string {
  return isSignedInOnly(expression) ? 'any signed-in user' : rolesLabel(policy.roles);
}

function policyFindings(table: ImportedTable, policy: ImportedPolicy): Omit<StaticFinding, 'id'>[] {
  const findings: Omit<StaticFinding, 'id'>[] = [];
  const base = {
    table: table.displayName,
    policy: policy.name,
    location: policy.location,
    suggestionSql: null,
  };
  if (onlyPrivileged(policy.roles)) return findings;
  const permissive = policy.mode === 'PERMISSIVE' && !narrowedByRestrictive(table, policy);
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

  if (permissive && write && policy.command !== 'INSERT' && !flaggedWrite) {
    const openUsing = isOpen(policy.using);
    const openCheck = policy.command !== 'DELETE' && isOpen(policy.withCheck);
    if (openUsing) {
      const verb =
        policy.command === 'ALL' ? 'read, add, change and delete' : policy.command === 'DELETE' ? 'delete' : 'change';
      const signedIn = isSignedInOnly(policy.using);
      findings.push({
        ...base,
        rule: 'open-write',
        severity: 'high',
        title: signedIn
          ? `${policy.command} policy "${policy.name}" only checks that someone is signed in`
          : `${policy.command} policy "${policy.name}" allows every row`,
        risk: `Its USING clause ${signedIn ? `(${policy.using}) is true for every signed-in user` : 'is always true'}, so ${whoLabel(policy, policy.using)} can ${verb} other people's rows in ${table.displayName}, as far as table grants allow.`,
        fix: 'Limit the policy to the row\'s owner, for example USING (owner_column = (select auth.uid())) with a matching WITH CHECK.',
      });
      flaggedWrite = true;
    } else if (openCheck) {
      findings.push({
        ...base,
        rule: 'open-write',
        severity: 'medium',
        title: `${policy.command} policy "${policy.name}" does not check the new row`,
        risk: `USING limits which rows can be changed, but WITH CHECK ${isSignedInOnly(policy.withCheck) ? 'only checks that someone is signed in' : 'is always true'}. A user can rewrite their own row with any values, including handing it to another user by changing its owner column.`,
        fix: 'Repeat the owner condition in WITH CHECK, or leave WITH CHECK out so PostgreSQL reuses the USING condition.',
      });
      flaggedWrite = true;
    }
  }

  if (permissive && (policy.command === 'INSERT' || policy.command === 'ALL') && isOpen(policy.withCheck) && !flaggedWrite) {
    const ownerColumns = userColumns(table);
    const storageObjects = table.schema === 'storage' && table.name === 'objects';
    const who = whoLabel(policy, policy.withCheck);
    const lead = isSignedInOnly(policy.withCheck)
      ? `Its WITH CHECK only asks whether someone is signed in, so ${who} can`
      : `WITH CHECK (true) lets ${who}`;
    findings.push({
      ...base,
      rule: 'open-insert',
      severity: ownerColumns.length > 0 || storageObjects ? 'high' : 'medium',
      title: `INSERT policy "${policy.name}" accepts any row`,
      risk: storageObjects
        ? `This lets ${who} upload files to any bucket and any path in Supabase Storage.`
        : ownerColumns.length > 0
          ? `${lead} insert rows with any values, so a row can claim to belong to another user through ${ownerColumns.join(', ')}.`
          : `${lead} insert rows with any values. That can be intended for something like a public form.`,
      fix: storageObjects
        ? "Limit uploads to one bucket and the user's own folder, for example WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text)."
        : ownerColumns.length > 0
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

  if (policy.mode === 'PERMISSIVE' && write && !flaggedWrite && policy.roles.includes('PUBLIC')) {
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
  const findings: Omit<StaticFinding, 'id'>[] = [];
  const explicitlyDisabled = table.rls === 'disabled';
  if (!table.definedInFiles && !explicitlyDisabled) return findings;
  if (table.rls !== 'enabled') {
    const exposed = table.schema === 'public';
    const policyNote =
      table.policies.length > 0
        ? ` Its ${table.policies.length === 1 ? 'policy has' : `${table.policies.length} policies have`} no effect until RLS is on.`
        : '';
    const elsewhere = table.definedInFiles ? '' : ' The table itself is defined outside these files.';
    findings.push({
      rule: 'rls-off',
      severity: exposed && table.definedInFiles ? 'high' : 'medium',
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? table.locations.at(0) ?? null,
      title: `Row level security is ${explicitlyDisabled ? 'disabled' : 'never enabled'} on ${table.displayName}`,
      risk:
        (exposed
          ? "Tables in the public schema are reachable through Supabase's API. Without RLS, anyone holding the project's public anon key can read and change every row, as far as table grants allow."
          : `Without RLS, any role with grants on ${table.displayName} reaches every row. This matters if the ${table.schema} schema is exposed through the API.`) +
        policyNote +
        elsewhere,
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
  } else if (table.policies.every((policy) => policy.mode === 'RESTRICTIVE')) {
    findings.push({
      rule: 'no-policies',
      severity: 'low',
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? null,
      title: `${table.displayName} has only restrictive policies`,
      risk: 'Restrictive policies only narrow access that a permissive policy grants. With no permissive policy, every request is denied.',
      fix: 'Add a permissive policy for each operation the app needs, and keep the restrictive ones as extra conditions.',
      suggestionSql: null,
    });
  }
  return findings;
}

function viewFindings(view: ImportedView, inventory: ImportedInventory): Omit<StaticFinding, 'id'>[] {
  if (view.schema !== 'public' || view.securityInvoker) return [];
  const protectedSources = view.sources.filter((source) =>
    inventory.tables.some((table) => `${table.schema}.${table.name}` === source && table.rls === 'enabled'),
  );
  const kind = view.materialized ? 'Materialized view' : 'View';
  return [
    {
      rule: 'view-bypass',
      severity: protectedSources.length > 0 ? 'high' : 'medium',
      table: view.displayName,
      policy: null,
      location: view.location,
      title: `${kind} ${view.displayName} skips row level security`,
      risk:
        (view.materialized
          ? 'A materialized view stores a copy of the rows and never applies the RLS of the tables it reads.'
          : 'A view runs with its owner\'s rights unless it sets security_invoker, so the RLS of the tables it reads does not apply to the caller.') +
        (protectedSources.length > 0
          ? ` It reads ${protectedSources.join(', ')}, which ${protectedSources.length === 1 ? 'has' : 'have'} RLS on, so the API can return rows those policies would hide.`
          : ' Views in the public schema are reachable through the API.'),
      fix: view.materialized
        ? 'Move the materialized view to a schema the API does not expose, or revoke SELECT on it from anon and authenticated.'
        : 'Create the view WITH (security_invoker = true) on PostgreSQL 15 or later, or move it out of the public schema.',
      suggestionSql: view.materialized
        ? `REVOKE SELECT ON ${qualified(view)} FROM anon, authenticated;`
        : `ALTER VIEW ${qualified(view)} SET (security_invoker = true);`,
    },
  ];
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
  for (const view of inventory.views ?? []) raw.push(...viewFindings(view, inventory));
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
