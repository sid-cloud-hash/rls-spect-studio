import { hashString } from './engine';
import type {
  Identity,
  ImportedColumn,
  ImportedPolicy,
  ImportedTable,
  Operation,
  Project,
  Scenario,
  Suite,
} from './types';

export const SUPABASE_CLI_VERSION = '3.1.0';
export const PGTAP_VERSION = '1.3.3';
export const DOCS_VERIFIED_ON = '2026-11-17';

/**
 * Deterministic identities used only inside generated local test packs.
 * These UUIDs exist nowhere else and are inserted into auth.users in the
 * test transaction, which is rolled back.
 */
export const IDENTITY_UUIDS: Record<string, string> = {
  'user-a': '8f2a0000-0000-4000-8000-0000000000a1',
  'user-b': '51c90000-0000-4000-8000-0000000000b1',
  editor: 'ed170000-0000-4000-8000-0000000000e1',
};

/** A fixture row owned by someone other than the acting test identity. */
export const OTHER_USER_UUID = '0ffe0000-0000-4000-8000-0000000000f1';

const OTHER_IDENTITY_ORDER = ['user-a', 'user-b', 'editor'] as const;

/**
 * Cross-user fixtures are owned by a second configured identity so deny checks
 * exercise two real authenticated users. The synthetic fixture owner is only a
 * fallback for identities that have no configured counterpart.
 */
function otherIdentityUuid(identityId: string): string | null {
  for (const candidate of OTHER_IDENTITY_ORDER) {
    if (candidate !== identityId && IDENTITY_UUIDS[candidate]) return IDENTITY_UUIDS[candidate];
  }
  return null;
}

export type ExclusionCode =
  | 'project-not-imported'
  | 'inventory-outdated'
  | 'table-not-imported'
  | 'columns-incomplete'
  | 'rls-not-enabled'
  | 'primary-key-unsupported'
  | 'owner-not-provable'
  | 'owner-column-ambiguous'
  | 'deny-not-provable'
  | 'restrictive-policy'
  | 'fixture-column-unknown'
  | 'foreign-key-unknown'
  | 'delete-allow-unsupported'
  | 'privileged-role'
  | 'anon-grants-unknown'
  | 'unknown-identity'
  | 'identity-uuid-unknown'
  | 'foreign-scenario';

export interface GeneratedScenario {
  scenarioId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: Scenario['expected'];
  assertion: string;
}

export interface ExcludedScenario {
  scenarioId: string;
  table: string;
  operation: Operation;
  identityId: string;
  code: ExclusionCode;
  reason: string;
}

export interface TestPackFile {
  name: string;
  contents: string;
}

export interface TestPackResult {
  status: 'generated' | 'empty';
  sqlFile: TestPackFile | null;
  readme: TestPackFile;
  generated: GeneratedScenario[];
  excluded: ExcludedScenario[];
  assertions: number;
  provenance: {
    projectId: string;
    projectName: string;
    suiteId: string;
    suiteName: string;
    inventoryImportedAt: string | null;
    files: string[];
    scenarioIds: string[];
  };
}

export interface GenerateTestPackInput {
  project: Project;
  suite: Suite;
  identities: Identity[];
  scenarios: Scenario[];
  scenarioIds: string[];
}

interface FixtureRow {
  id: string;
  ownerId: string;
  insertSql: string;
}

interface Prepared {
  scenario: Scenario;
  table: ImportedTable;
  ownerColumn: string;
  ownerId: string;
  fixtureRowId?: string;
}

function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function commentText(value: string): string {
  return oneLine(value).slice(0, 180);
}

function qIdent(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function qTable(table: ImportedTable): string {
  return `${qIdent(table.schema)}.${qIdent(table.name)}`;
}

function qLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function wrapSql(body: string, baseTag = 'pgtap'): string {
  let suffix = 0;
  let tag = `$${baseTag}$`;
  while (body.includes(tag)) {
    suffix += 1;
    tag = `$${baseTag}${suffix}$`;
  }
  return `${tag}${body}${tag}`;
}

function hexPad(value: number, length: number): string {
  return (value >>> 0).toString(16).padStart(8, '0').slice(0, length);
}

function deterministicUuid(seed: string): string {
  const a = hexPad(hashString(seed), 8);
  const b = hexPad(hashString(`${seed}|b`), 8);
  const c = hexPad(hashString(`${seed}|c`), 8);
  const d = hexPad(hashString(`${seed}|d`), 8);
  return `${a}-${b.slice(0, 4)}-4${b.slice(4, 7)}-8${c.slice(0, 3)}-${c.slice(3, 8)}${d.slice(0, 7)}`;
}

function identityEmail(id: string): string {
  return `pgtap-${id.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}@example.invalid`;
}

function normalizeType(type: string): string {
  return type.replace(/\s+/g, ' ').trim().toLowerCase();
}

function isUuidColumn(column: ImportedColumn | undefined): boolean {
  return Boolean(column && normalizeType(column.type) === 'uuid');
}

function policyApplies(policy: ImportedPolicy, operation: Operation): boolean {
  if (policy.command !== 'ALL' && policy.command !== operation) return false;
  return policy.roles.some((role) => {
    const normalized = role.toUpperCase();
    return normalized === 'PUBLIC' || normalized === 'AUTHENTICATED';
  });
}

function ownerColumnFromExpression(expression: string | null): string | null {
  if (!expression) return null;
  let value = expression.trim();
  while (value.startsWith('(') && value.endsWith(')')) {
    let depth = 0;
    let wraps = true;
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] === '(') depth += 1;
      if (value[index] === ')') depth -= 1;
      if (depth === 0 && index < value.length - 1) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    value = value.slice(1, -1).trim();
  }
  const forward =
    /^(?:[A-Za-z_][A-Za-z0-9_$]*\s*\.\s*)?(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))\s*=\s*auth\.uid\(\)$/i.exec(
      value,
    );
  const reversed =
    /^auth\.uid\(\)\s*=\s*(?:[A-Za-z_][A-Za-z0-9_$]*\s*\.\s*)?(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))$/i.exec(
      value,
    );
  const match = forward ?? reversed;
  if (!match) return null;
  return match[1] ?? match[2].toLowerCase();
}

function expressionOwnerFor(policy: ImportedPolicy, operation: Operation): string | null {
  if (operation === 'INSERT') return ownerColumnFromExpression(policy.withCheck);
  return ownerColumnFromExpression(policy.using);
}

function ownerColumn(columnName: string, table: ImportedTable): ImportedColumn | undefined {
  return (
    table.columns.find((column) => column.name === columnName) ??
    table.columns.find((column) => column.name.toLowerCase() === columnName.toLowerCase())
  );
}

function policyOwnerCandidates(
  policies: ImportedPolicy[],
  operation: Operation,
): string[] {
  const names = new Set<string>();
  for (const policy of policies) {
    const name = expressionOwnerFor(policy, operation);
    if (name) names.add(name);
  }
  return Array.from(names);
}

function isAuthUsersForeignKey(
  table: ImportedTable,
  column: ImportedColumn,
): boolean {
  return table.foreignKeys.some(
    (foreign) =>
      foreign.columns.length === 1 &&
      foreign.columns[0] === column.name &&
      foreign.referencedSchema === 'auth' &&
      foreign.referencedTable === 'users' &&
      foreign.referencedColumns.length === 1 &&
      foreign.referencedColumns[0] === 'id',
  );
}

function hasUnknownForeignKey(table: ImportedTable, column: ImportedColumn): boolean {
  return table.foreignKeys.some(
    (foreign) =>
      foreign.columns.includes(column.name) &&
      !(foreign.referencedSchema === 'auth' && foreign.referencedTable === 'users'),
  );
}

function knownFixtureValue(
  table: ImportedTable,
  column: ImportedColumn,
  rowId: string,
  ownerId: string,
  ownerColumnName: string,
): string | null {
  const type = normalizeType(column.type);
  if (column.name === ownerColumnName) return qLiteral(ownerId);
  if (column.name === table.primaryKey[0]) return qLiteral(rowId);
  if (isAuthUsersForeignKey(table, column)) return qLiteral(OTHER_USER_UUID);
  if (type === 'uuid') return qLiteral(deterministicUuid(`${table.displayName}|${column.name}|${rowId}`));
  if (type === 'boolean' || type === 'bool') return 'false';
  if (
    type === 'smallint' ||
    type === 'integer' ||
    type === 'bigint' ||
    type === 'int2' ||
    type === 'int4' ||
    type === 'int8' ||
    type === 'numeric' ||
    type === 'decimal' ||
    type.startsWith('numeric(') ||
    type.startsWith('decimal(') ||
    type === 'real' ||
    type === 'double precision' ||
    type === 'money'
  ) {
    return '1';
  }
  if (type === 'text' || type.startsWith('character varying') || type.startsWith('varchar')) {
    return qLiteral('fixture');
  }
  if (type.startsWith('character(') || type.startsWith('char(')) {
    return qLiteral('fixture');
  }
  if (type === 'json' || type === 'jsonb') return qLiteral('{}');
  if (
    type.startsWith('timestamp') ||
    type.startsWith('date') ||
    type.startsWith('time')
  ) {
    return 'now()';
  }
  if (type === 'interval') return qLiteral('1 day');
  return null;
}

function requiredColumns(table: ImportedTable, ownerColumnName: string): ImportedColumn[] {
  return table.columns.filter(
    (column) =>
      column.name === ownerColumnName ||
      column.name === table.primaryKey[0] ||
      (!column.nullable && !column.hasDefault && !column.generated),
  );
}

function tableExclusion(
  table: ImportedTable | undefined,
  ownerColumnName: string | null,
): { code: ExclusionCode; reason: string } | null {
  if (!table || !table.definedInFiles) {
    return {
      code: 'table-not-imported',
      reason:
        'The table is not fully defined by CREATE TABLE in the imported files, so columns and fixtures cannot be proven.',
    };
  }
  if (!table.columnsComplete) {
    return {
      code: 'columns-incomplete',
      reason:
        'The imported table contains ALTER or column syntax that the static analyser cannot model, so fixture columns are incomplete.',
    };
  }
  if (table.rls !== 'enabled') {
    return {
      code: 'rls-not-enabled',
      reason: `RLS is ${table.rls === 'disabled' ? 'explicitly disabled' : 'not enabled'} in the imported files.`,
    };
  }
  if (table.primaryKey.length !== 1) {
    return {
      code: 'primary-key-unsupported',
      reason: 'Fixture rows require a single-column primary key declared in the imported files.',
    };
  }
  const key = table.columns.find((column) => column.name === table.primaryKey[0]);
  if (!isUuidColumn(key)) {
    return {
      code: 'primary-key-unsupported',
      reason: 'Fixture rows require a UUID primary key so deterministic test IDs can be generated.',
    };
  }
  if (!ownerColumnName) return null;
  const owner = ownerColumn(ownerColumnName, table);
  if (!owner || !isUuidColumn(owner)) {
    return {
      code: 'owner-not-provable',
      reason: 'The ownership policy does not map to a UUID column on the imported table. Do not infer identity from user metadata.',
    };
  }
  for (const column of requiredColumns(table, owner.name)) {
    if (hasUnknownForeignKey(table, column)) {
      return {
        code: 'foreign-key-unknown',
        reason: `Column ${column.name} references a table outside auth.users; the imported fixtures cannot satisfy that foreign key safely.`,
      };
    }
    if (
      knownFixtureValue(table, column, deterministicUuid('probe'), OTHER_USER_UUID, owner.name) ===
      null
    ) {
      return {
        code: 'fixture-column-unknown',
        reason: `Column ${column.name} has type ${column.type}; no safe deterministic fixture value is known for it.`,
      };
    }
  }
  return null;
}

function baseOutcomeFor(table: ImportedTable, operation: Operation): ImportedPolicy[] {
  return table.policies.filter(
    (policy) =>
      policy.mode === 'PERMISSIVE' && policyApplies(policy, operation),
  );
}

function restrictiveFor(table: ImportedTable, operation: Operation): ImportedPolicy[] {
  return table.policies.filter(
    (policy) => policy.mode === 'RESTRICTIVE' && policyApplies(policy, operation),
  );
}

function globalOwnerFor(table: ImportedTable): string | null {
  const names = new Set<string>();
  for (const operation of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const) {
    for (const policy of baseOutcomeFor(table, operation)) {
      const name = expressionOwnerFor(policy, operation);
      if (name) names.add(name);
    }
  }
  if (names.size !== 1) return null;
  return Array.from(names)[0];
}

function buildAssertion(
  scenario: Scenario,
  table: ImportedTable,
  targetRowId: string,
  insertRowId: string,
  insertOwnerId: string,
  ownerColumnName: string,
): string {
  const qualified = qTable(table);
  const key = qIdent(table.primaryKey[0]);
  const prefix = `Scenario ${scenario.id}`;

  if (scenario.operation === 'SELECT') {
    if (scenario.expected === 'allow') {
      const query = `select 'rls-ok'::text from ${qualified} where ${key} = ${qLiteral(targetRowId)}`;
      return `select results_eq(\n  ${wrapSql(query)},\n  array['rls-ok'],\n  ${qLiteral(
        `${prefix}: a permitted SELECT returns the fixture row.`,
      )}\n);`;
    }
    const query = `select 1 from ${qualified} where ${key} = ${qLiteral(targetRowId)}`;
    return `select is_empty(\n  ${wrapSql(query)},\n  ${qLiteral(
      `${prefix}: a denied SELECT reveals no fixture row.`,
    )}\n);`;
  }

  if (scenario.operation === 'UPDATE') {
    const query = `update ${qualified} set ${key} = ${key} where ${key} = ${qLiteral(
      targetRowId,
    )} returning 1`;
    if (scenario.expected === 'allow') {
      return `select results_eq(\n  ${wrapSql(query)},\n  'values (1)',\n  ${qLiteral(
        `${prefix}: a permitted UPDATE affects the owner row.`,
      )}\n);`;
    }
    return `select is_empty(\n  ${wrapSql(query)},\n  ${qLiteral(
      `${prefix}: a denied UPDATE affects no rows.`,
    )}\n);`;
  }

  if (scenario.operation === 'DELETE') {
    const query = `delete from ${qualified} where ${key} = ${qLiteral(targetRowId)} returning 1`;
    return `select is_empty(\n  ${wrapSql(query)},\n  ${qLiteral(
      `${prefix}: a denied DELETE affects no rows.`,
    )}\n);`;
  }

  const owner = ownerColumn(ownerColumnName, table);
  const insertColumns = requiredColumns(table, ownerColumnName);
  const values = insertColumns.map((column) => {
    const value = knownFixtureValue(
      table,
      column,
      insertRowId,
      insertOwnerId,
      ownerColumnName,
    );
    return value ?? 'null';
  });
  const columnList = insertColumns.map((column) => qIdent(column.name)).join(', ');
  const query = `insert into ${qualified} (${columnList}) values (${values.join(', ')}) returning 1`;
  if (scenario.expected === 'allow') {
    return `select results_eq(\n  ${wrapSql(query)},\n  'values (1)',\n  ${qLiteral(
      `${prefix}: a permitted INSERT writes the owner row (${
        owner?.name ?? ownerColumnName
      } = current user).`,
    )}\n);`;
  }
  // A denied INSERT only demonstrates RLS when PostgreSQL rejects it with the
  // WITH CHECK policy error. A missing privilege, constraint or trigger error
  // has a different message and must not satisfy this assertion.
  const rlsMessage = `new row violates row-level security policy for table "${table.name}"`;
  return `select throws_ok(\n  ${wrapSql(query)},\n  '42501',\n  ${qLiteral(
    rlsMessage,
  )},\n  ${qLiteral(
    `${prefix}: a denied INSERT is rejected by the row-level security WITH CHECK policy.`,
  )}\n);`;
}

interface PreflightTable {
  table: ImportedTable;
  insertColumns: string[];
  alwaysInsertedColumns: string[];
}

/**
 * Builds per-table runtime preflight blocks. They run as the connection role
 * before fixtures and are not pgTAP assertions, so the plan is unchanged.
 * A failure aborts the transaction instead of producing a misleading pass.
 */
function preflightFor(tables: PreflightTable[]): string[] {
  const lines: string[] = [];
  for (const entry of tables) {
    const schema = qLiteral(entry.table.schema);
    const name = qLiteral(entry.table.name);
    const role = qLiteral('authenticated');
    const table = entry.table;
    lines.push(
      `-- RLSpect preflight for ${commentText(table.displayName)}: fail closed before fixtures.`,
    );
    const body: string[] = [
      'declare',
      '  v_oid oid;',
      '  v_kind "char";',
      '  v_rls boolean;',
      '  v_force boolean;',
      '  v_owner oid;',
      '  v_role_super boolean;',
      '  v_role_bypass boolean;',
      '  v_trigger text;',
      '  v_trigger_relation text;',
      '  v_rule text;',
    ];
    if (entry.insertColumns.length > 0) {
      body.push('  v_seq_schema text;', '  v_seq_name text;', '  v_column text;');
    }
    body.push(
      'begin',
      '  select c.oid, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relowner',
      '    into v_oid, v_kind, v_rls, v_force, v_owner',
      '    from pg_catalog.pg_class c',
      '    join pg_catalog.pg_namespace n on n.oid = c.relnamespace',
      `   where n.nspname = ${schema} and c.relname = ${name};`,
      '  if v_oid is null then',
      `    raise exception 'RLSpect preflight failed: relation %.% does not exist in this database.', ${schema}, ${name};`,
      '  end if;',
      "  if v_kind::text not in ('r', 'p') then",
      `    raise exception 'RLSpect preflight failed: %.% is not an ordinary or partitioned table (relkind %).', ${schema}, ${name}, v_kind;`,
      '  end if;',
      '  if not v_rls then',
      `    raise exception 'RLSpect preflight failed: row level security is disabled on %.%.', ${schema}, ${name};`,
      '  end if;',
      '',
      '  -- RLS can be bypassed by a superuser, a BYPASSRLS role, or the table owner.',
      '  -- Membership is checked with MEMBER semantics (direct or indirect) so an',
      '  -- inherited ownership path is rejected rather than assumed safe.',
      `  select r.rolsuper, r.rolbypassrls into v_role_super, v_role_bypass`,
      "    from pg_catalog.pg_roles r where r.rolname = 'authenticated';",
      '  if not found then',
      "    raise exception 'RLSpect preflight failed: role authenticated does not exist in this database.';",
      '  end if;',
      '  if v_role_super or v_role_bypass then',
      `    raise exception 'RLSpect preflight failed: role authenticated has SUPERUSER or BYPASSRLS and can bypass row level security on %.%.', ${schema}, ${name};`,
      '  end if;',
      `  if pg_catalog.pg_has_role('authenticated', v_owner, 'MEMBER') and not v_force then`,
      `    raise exception 'RLSpect preflight failed: role authenticated effectively owns %.% and row level security is not forced (relforcerowsecurity = false).', ${schema}, ${name};`,
      '  end if;',
      '',
      '  -- A BEFORE trigger that returns NULL or a DO INSTEAD rule can change what an',
      '  -- is_empty() assertion observes, so unmodelled rewrite behaviour fails closed.',
      '  -- Partitioned tables are checked together with every descendant relation,',
      '  -- because a trigger on a leaf partition affects rows of the tested parent.',
      '  with recursive descendants as (',
      '    select v_oid as relid',
      '    union all',
      '    select i.inhrelid',
      '      from pg_catalog.pg_inherits i',
      '      join descendants d on i.inhparent = d.relid',
      '  )',
      '  select t.tgname, n.nspname || \'.\' || c.relname',
      '    into v_trigger, v_trigger_relation',
      '    from pg_catalog.pg_trigger t',
      '    join descendants d on d.relid = t.tgrelid',
      '    join pg_catalog.pg_class c on c.oid = t.tgrelid',
      '    join pg_catalog.pg_namespace n on n.oid = c.relnamespace',
      "   where not t.tgisinternal and t.tgenabled <> 'D'",
      '   order by t.tgname limit 1;',
      '  if found then',
      `    raise exception 'RLSpect preflight failed: %.% or a descendant relation has an enabled user-defined trigger % on %. Trigger behavior is not modelled by this pack and could mask row-level security results.', ${schema}, ${name}, v_trigger, v_trigger_relation;`,
      '  end if;',
      '  select r.rulename into v_rule',
      '    from pg_catalog.pg_rewrite r',
      "   where r.ev_class = v_oid and r.rulename <> '_RETURN'",
      '   order by r.rulename limit 1;',
      '  if found then',
      `    raise exception 'RLSpect preflight failed: %.% has a user-defined rewrite rule %. Rewrite-rule behavior is not modelled by this pack and could mask row-level security results.', ${schema}, ${name}, v_rule;`,
      '  end if;',
    );
    if (entry.insertColumns.length > 0) {
      const provided = entry.alwaysInsertedColumns.map((column) => qLiteral(column)).join(', ');
      body.push(
        '',
        '  -- A missing privilege would surface as "permission denied for table", which must',
        '  -- never satisfy an assertion that expects an RLS policy denial.',
        `  if not pg_catalog.has_schema_privilege(${role}, ${schema}, 'USAGE') then`,
        `    raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on schema %.', ${schema};`,
        '  end if;',
      );
      for (const column of entry.insertColumns) {
        body.push(
          `  if not pg_catalog.has_column_privilege(${role}, v_oid, ${qLiteral(column)}, 'INSERT') then`,
          `    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', ${schema}, ${name}, ${qLiteral(
            column,
          )};`,
          '  end if;',
        );
      }
      body.push(
        '',
        '  for v_seq_schema, v_seq_name, v_column in',
        '    select sn.nspname, sc.relname, a.attname',
        '      from pg_catalog.pg_depend d',
        "      join pg_catalog.pg_class sc on sc.oid = d.objid and sc.relkind = 'S'",
        '      join pg_catalog.pg_namespace sn on sn.oid = sc.relnamespace',
        '      join pg_catalog.pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid',
        "     where d.refobjid = v_oid and d.deptype in ('a', 'i')",
        '  loop',
        `    if v_column <> all (array[${provided}]::text[]) then`,
        `      if not pg_catalog.has_sequence_privilege(${role}, format('%I.%I', v_seq_schema, v_seq_name), 'USAGE') then`,
        "        raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on sequence %.% required by default for column %.', v_seq_schema, v_seq_name, v_column;",
        '      end if;',
        '    end if;',
        '  end loop;',
      );
    }
    body.push('end');
    lines.push(`do ${wrapSql(body.join('\n'), 'rls_preflight')};`, '');
  }
  return lines;
}

function tableKey(table: ImportedTable): string {
  return `${table.schema}.${table.name}`;
}


function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'test-pack';
}

function readmeFor(
  input: GenerateTestPackInput,
  pack: Omit<TestPackResult, 'readme'>,
  fixtureLines: string[],
  authLines: string[],
  fixtureOwners: string[],
): string {
  const usedIdentities = Array.from(
    new Set(pack.generated.map((item) => item.identityId)),
  )
    .map((id) => input.identities.find((identity) => identity.id === id))
    .filter((identity): identity is Identity => Boolean(identity));

  const generatedRows =
    pack.generated.length === 0
      ? '_None._'
      : [
          '| Scenario | Table | Operation | Test identity | Expected |',
          '| --- | --- | --- | --- | --- |',
          ...pack.generated.map(
            (item) =>
              `| ${oneLine(item.scenarioId).replace(/\|/g, '\\|')} | ${oneLine(
                item.table,
              ).replace(/\|/g, '\\|')} | ${item.operation} | ${item.identityId} | ${
                item.expected
              } |`,
          ),
        ].join('\n');

  const excludedRows =
    pack.excluded.length === 0
      ? '_None._'
      : pack.excluded
          .map(
            (item) =>
              `- **${item.scenarioId}** (${item.operation} on ${item.table}, ${item.identityId}) — \`${item.code}\`: ${item.reason}`,
          )
          .join('\n');

  const usedIdentityUuids = new Set(usedIdentities.map((identity) => IDENTITY_UUIDS[identity.id]));
  const extraOwnerRows = fixtureOwners
    .filter((uuid) => !usedIdentityUuids.has(uuid))
    .map((uuid) => {
      const id = Object.keys(IDENTITY_UUIDS).find((key) => IDENTITY_UUIDS[key] === uuid);
      return `| Fixture owner${id ? ` (${id})` : ''} | \`${uuid}\` | Owns rows that must stay invisible to the acting identity. |`;
    });

  const identityRows =
    usedIdentities.length === 0 && extraOwnerRows.length === 0
      ? '_No authenticated identities were used._'
      : [
          '| Identity | JWT `sub` | Notes |',
          '| --- | --- | --- |',
          ...usedIdentities.map(
            (identity) =>
              `| ${identity.label} (\`${identity.id}\`) | \`${IDENTITY_UUIDS[identity.id]}\` | ${
                identity.note
              } |`,
          ),
          ...extraOwnerRows,
        ].join('\n');

  return `# pgTAP test pack — ${oneLine(input.project.name)} / ${oneLine(input.suite.name)}

> **UNEXECUTED.** This file was generated statically from imported migration text and
> scenarios. RLSpect Studio has not contacted a database, has not run these tests, and
> has not recorded any pgTAP output. Do not treat this pack as evidence until you run it
> locally and record the actual result.

## Versions and supported local workflow

- Generated against **Supabase CLI ${SUPABASE_CLI_VERSION}** (npm package \`supabase\`) and **pgTAP ${PGTAP_VERSION}**.
- Documentation checked on ${DOCS_VERIFIED_ON}.
- Default and only target: a **local Supabase development database** started by \`supabase start\`.
- Apply the imported migrations locally (for example \`supabase db reset\`), then run \`supabase test db\`.
- \`supabase test db\` discovers \`supabase/tests/*.sql\` and runs each file in its own transaction that is rolled back.
- Do **not** point this pack at production, a hosted project, or a \`--remote\` target.

## Prerequisites

1. Docker and the Supabase CLI are installed locally.
2. The local database schema matches the migration files named in this pack.
3. The \`authenticated\` role has the table privileges required by the scenarios (SELECT,
   INSERT, UPDATE, DELETE). Missing grants abort the runtime preflight; they never make a
   denied check pass. This pack does not grant privileges.
4. The test runner connects as a role that can insert into \`auth.users\` and bypass RLS
   for fixture setup. The default \`postgres\` role used by \`supabase test db\` does this.

## Runtime preflight

Before any fixture or assertion, the SQL runs one dollar-quoted \`do\` block per table
referenced by the assertions. The delimiter is derived from the complete block body, so an
imported identifier can never terminate the block. It aborts the file with
\`RLSpect preflight failed: …\` when the
table is missing from its schema, is not an ordinary or partitioned table, has row-level
security disabled (read from \`pg_class.relrowsecurity\`), or — for tables with INSERT checks —
when \`authenticated\` lacks schema \`USAGE\`, column \`INSERT\`, or a required sequence \`USAGE\`.
It also aborts when \`authenticated\` does not exist, is \`SUPERUSER\` or \`BYPASSRLS\`, or
effectively owns the table (including through role membership) without
\`relforcerowsecurity = true\`. A table with an enabled user-defined trigger or a user-defined
rewrite rule other than \`_RETURN\` is rejected before fixtures because those behaviors are not
modelled and could mask row-level security results; triggers are checked on the table and on
every descendant partition, while internal triggers are ignored. The block
is not a pgTAP assertion and does not change the plan. A failure means the database does not
match the assumptions in this pack; fix the schema or grants rather than removing the
preflight. The preflight checks these conditions but does not certify the whole RLS design,
and the target remains self-declared by the run output.

## Provenance

- Project: ${oneLine(input.project.name)} (\`${input.project.id}\`)
- Suite: ${oneLine(input.suite.name)} (\`${input.suite.id}\`)
- Inventory imported at: ${pack.provenance.inventoryImportedAt ?? 'not available'}
- Source files: ${pack.provenance.files.map((file) => `\`${file}\``).join(', ') || 'none'}
- Scenario IDs: ${pack.provenance.scenarioIds.map((id) => `\`${oneLine(id)}\``).join(', ') || 'none'}
- Generated assertions: ${pack.assertions}

## Test identities

The tests use the JWT subject claim, not user-editable metadata. Each authenticated block
sets \`role\` and \`request.jwt.claim.sub\` inside the transaction, then resets both.

${identityRows}

\`anon\` and \`service_role\` are never used to claim an RLS result:
- \`anon\` checks are excluded unless anonymous table grants are known from the import; they
  are not in this pack.
- \`service_role\` bypasses RLS (BYPASSRLS), so any check under that role is excluded as
  not applicable rather than reported as a pass.

## Fixtures

Fixtures run before the role switches and are removed by the final \`rollback\`.

Auth users created in the transaction:
${authLines.map((line) => `- ${line}`).join('\n') || '- _None._'}

Fixture rows inserted:
${fixtureLines.map((line) => `- ${line}`).join('\n') || '- _None._'}

All fixture IDs are deterministic for this scenario set. Existing rows are not updated or
deleted. \`auth.users\` inserts use \`on conflict (id) do nothing\` so a local user with the
same ID is left untouched.

## Expected results

${generatedRows}

## Cannot generate safely

These scenarios were not emitted. The reason is shown verbatim instead of guessing at a
test that could pass for the wrong reason.

${excludedRows}

## Cleanup and rollback

- The file starts with \`begin;\` and ends with \`rollback;\`.
- Any fixture rows, JWT settings, and row changes (including denied DELETE attempts) are
  discarded with the transaction.
- The generated SQL contains no \`commit\`, \`truncate\`, \`drop table\`, or fixture cleanup
  against customer rows.
- If an assertion fails, pgTAP still executes \`rollback\`; no fixture persists.

## What these tests do not prove

- Table or function grants beyond the INSERT privileges checked by the preflight, triggers,
  defaults, constraints, or application-level authorization.
- Policies that depend on custom claims, roles other than \`authenticated\`, joins, or
  functions are not modelled and are excluded rather than guessed.
- Anonymous access, service-role access, and any hosted or production environment.
- A passing local run does not prove production is configured the same way.

## Recording actual output

Run \`supabase test db\` locally and keep the pgTAP output with the pull request or audit
record. This export is still labelled **UNEXECUTED** until real output is recorded; no
pgTAP output is imported automatically in this phase.

## Run

\`\`\`bash
supabase start
supabase db reset
supabase test db
\`\`\`
`;
}

export function generateTestPack(input: GenerateTestPackInput): TestPackResult {
  const inventory = input.project.importedInventory;
  const identityById = new Map(input.identities.map((identity) => [identity.id, identity]));
  const selected: Scenario[] = [];
  for (const id of input.scenarioIds) {
    const found = input.scenarios.find((scenario) => scenario.id === id);
    if (found) selected.push(found);
  }

  const generated: GeneratedScenario[] = [];
  const excluded: ExcludedScenario[] = [];
  const prepared: Prepared[] = [];

  const exclude = (scenario: Scenario, code: ExclusionCode, reason: string) => {
    excluded.push({
      scenarioId: scenario.id,
      table: scenario.table,
      operation: scenario.operation,
      identityId: scenario.identityId,
      code,
      reason,
    });
  };

  for (const scenario of selected) {
    if (scenario.projectId !== input.project.id || scenario.suiteId !== input.suite.id) {
      exclude(
        scenario,
        'foreign-scenario',
        `The scenario belongs to project ${scenario.projectId} and suite ${scenario.suiteId}, not the selected project ${input.project.id} and suite ${input.suite.id}. It is never emitted under this pack's provenance.`,
      );
      continue;
    }
    const identity = identityById.get(scenario.identityId);
    if (!identity) {
      exclude(
        scenario,
        'unknown-identity',
        'The scenario references an identity that is not configured in the studio.',
      );
      continue;
    }
    if (identity.kind === 'privileged') {
      exclude(
        scenario,
        'privileged-role',
        'service_role bypasses RLS. This check is excluded and not applicable to an RLS pass.',
      );
      continue;
    }
    if (identity.kind === 'anon') {
      exclude(
        scenario,
        'anon-grants-unknown',
        'Anonymous table grants and privileges are not in the static import, so an anon check cannot distinguish a grant denial from an RLS denial safely.',
      );
      continue;
    }
    if (!inventory || input.project.template !== 'imported') {
      exclude(
        scenario,
        'project-not-imported',
        'Only projects created from a static SQL import can produce a schema-aware pgTAP pack.',
      );
      continue;
    }
    if (inventory.version !== 2) {
      exclude(
        scenario,
        'inventory-outdated',
        'This inventory predates the fixture metadata version. Re-import the SQL files before generating tests.',
      );
      continue;
    }
    if (!IDENTITY_UUIDS[identity.id]) {
      exclude(
        scenario,
        'identity-uuid-unknown',
        'The authenticated identity has no deterministic test UUID, so a JWT subject cannot be set safely.',
      );
      continue;
    }

    const table = inventory.tables.find(
      (item) => item.displayName === scenario.table || `${item.schema}.${item.name}` === scenario.table,
    );
    if (!table) {
      exclude(
        scenario,
        'table-not-imported',
        `The table ${scenario.table} is not present in the imported inventory.`,
      );
      continue;
    }

    const baseProblem = tableExclusion(table, null);
    if (baseProblem) {
      exclude(scenario, baseProblem.code, baseProblem.reason);
      continue;
    }

    const policies = baseOutcomeFor(table, scenario.operation);
    const restrictive = restrictiveFor(table, scenario.operation);
    let ownerName: string | null = null;
    if (scenario.expected === 'allow') {
      if (scenario.operation === 'DELETE') {
        exclude(
          scenario,
          'delete-allow-unsupported',
          'Permitted DELETE assertions are not generated because deleting a fixture row could invalidate later assertions in the same transaction.',
        );
        continue;
      }
      if (restrictive.length > 0) {
        exclude(
          scenario,
          'restrictive-policy',
          'At least one applicable RESTRICTIVE policy could deny this operation; static analysis cannot prove the allow result.',
        );
        continue;
      }
      const candidates = policyOwnerCandidates(policies, scenario.operation);
      if (candidates.length === 0) {
        exclude(
          scenario,
          'owner-not-provable',
          'No applicable permissive policy compares a table column with auth.uid(), so owner-scoped fixture rows cannot be generated.',
        );
        continue;
      }
      if (candidates.length > 1) {
        exclude(
          scenario,
          'owner-column-ambiguous',
          `Applicable policies reference more than one owner column (${candidates.join(', ')}); the fixture owner is ambiguous.`,
        );
        continue;
      }
      ownerName = candidates[0];
      if (
        scenario.operation === 'UPDATE' &&
        policies.some((policy) => {
          if (!policy.withCheck) return false;
          const checkOwner = ownerColumnFromExpression(policy.withCheck);
          return checkOwner !== ownerName;
        })
      ) {
        exclude(
          scenario,
          'owner-not-provable',
          'An applicable UPDATE policy uses a WITH CHECK expression that is not the same owner comparison, so a permitted write cannot be proven.',
        );
        continue;
      }
    } else {
      if (policies.some((policy) => !expressionOwnerFor(policy, scenario.operation))) {
        exclude(
          scenario,
          'deny-not-provable',
          'An applicable permissive policy is not an owner comparison, so a different-owner fixture cannot prove this denial.',
        );
        continue;
      }
      ownerName =
        policyOwnerCandidates(policies, scenario.operation)[0] ?? globalOwnerFor(table);
      if (!ownerName) {
        exclude(
          scenario,
          'owner-not-provable',
          'No applicable policy maps rows to a UUID owner, so a cross-user fixture cannot be built safely.',
        );
        continue;
      }
    }

    const tableProblem = tableExclusion(table, ownerName);
    if (tableProblem) {
      exclude(scenario, tableProblem.code, tableProblem.reason);
      continue;
    }
    const owner = ownerColumn(ownerName, table);
    if (!owner || !isUuidColumn(owner)) {
      exclude(
        scenario,
        'owner-not-provable',
        'The ownership policy does not map to a UUID column on the imported table.',
      );
      continue;
    }

    const currentUuid = IDENTITY_UUIDS[identity.id];
    const fixtureOwner =
      scenario.expected === 'allow' ? currentUuid : otherIdentityUuid(identity.id) ?? OTHER_USER_UUID;
    const fixtureRowId = deterministicUuid(`${table.displayName}|row|${fixtureOwner}`);
    const insertRowId = deterministicUuid(`${table.displayName}|insert|${scenario.id}`);
    const assertion = buildAssertion(
      scenario,
      table,
      scenario.operation === 'INSERT' ? insertRowId : fixtureRowId,
      insertRowId,
      scenario.expected === 'allow' ? currentUuid : fixtureOwner,
      owner.name,
    );
    generated.push({
      scenarioId: scenario.id,
      table: table.displayName,
      operation: scenario.operation,
      identityId: scenario.identityId,
      expected: scenario.expected,
      assertion,
    });
    prepared.push({
      scenario,
      table,
      ownerColumn: owner.name,
      ownerId: fixtureOwner,
      ...(scenario.operation === 'INSERT' ? {} : { fixtureRowId }),
    });
  }

  const provenance = {
    projectId: input.project.id,
    projectName: input.project.name,
    suiteId: input.suite.id,
    suiteName: input.suite.name,
    inventoryImportedAt: inventory?.importedAt ?? null,
    files: inventory?.files.map((file) => file.name) ?? [],
    scenarioIds: generated.map((item) => item.scenarioId),
  };

  const base = {
    status: generated.length > 0 ? ('generated' as const) : ('empty' as const),
    sqlFile: null as TestPackFile | null,
    generated,
    excluded,
    assertions: generated.length,
    provenance,
  };

  const fixtureLines: string[] = [];
  const authLines: string[] = [];
  const authIds = new Set<string>();
  for (const item of prepared) {
    authIds.add(IDENTITY_UUIDS[item.scenario.identityId]);
    authIds.add(item.ownerId);
  }
  for (const uuid of Array.from(authIds).sort()) {
    const id = Object.keys(IDENTITY_UUIDS).find((key) => IDENTITY_UUIDS[key] === uuid);
    authLines.push(
      `\`${uuid}\`${id ? ` (${id})` : ' (fixture owner)'} — ${identityEmail(id ?? 'fixture-owner')}`,
    );
  }

  let sql = '';
  if (generated.length > 0) {
    const rowsByKey = new Map<string, FixtureRow>();
    for (const item of prepared) {
      if (!item.fixtureRowId) continue;
      const key = `${item.table.displayName}|${item.ownerId}`;
      if (rowsByKey.has(key)) continue;
      const insertColumns = requiredColumns(item.table, item.ownerColumn);
      const values = insertColumns.map(
        (column) =>
          knownFixtureValue(
            item.table,
            column,
            item.fixtureRowId as string,
            item.ownerId,
            item.ownerColumn,
          ) ?? 'null',
      );
      const sqlStatement = `insert into ${qTable(item.table)} (${insertColumns
        .map((column) => qIdent(column.name))
        .join(', ')}) values (${values.join(', ')});`;
      rowsByKey.set(key, {
        id: item.fixtureRowId,
        ownerId: item.ownerId,
        insertSql: sqlStatement,
      });
      fixtureLines.push(
        `${item.table.displayName}: id \`${item.fixtureRowId}\`, owner \`${item.ownerId}\` — one deterministic isolated row.`,
      );
    }

    const preflightTables: PreflightTable[] = [];
    const byTable = new Map<string, Prepared[]>();
    for (const item of prepared) {
      const key = tableKey(item.table);
      const group = byTable.get(key);
      if (group) group.push(item);
      else byTable.set(key, [item]);
    }
    for (const [, group] of Array.from(byTable.entries()).sort(([a], [b]) => a.localeCompare(b))) {
      const insertSets = group
        .filter((item) => item.scenario.operation === 'INSERT')
        .map((item) => requiredColumns(item.table, item.ownerColumn).map((column) => column.name));
      const insertColumns = Array.from(new Set(insertSets.flat())).sort();
      const alwaysInsertedColumns =
        insertSets.length === 0
          ? []
          : insertSets
              .slice(1)
              .reduce((shared, next) => shared.filter((name) => next.includes(name)), insertSets[0])
              .sort();
      preflightTables.push({
        table: group[0].table,
        insertColumns,
        alwaysInsertedColumns,
      });
    }

    const lines: string[] = [
      '-- RLSpect Studio — generated pgTAP RLS test pack',
      '-- UNEXECUTED. Generated statically; no database was contacted.',
      '-- Local Supabase development database only. Never run against production.',
      `-- Project: ${commentText(input.project.name)}`,
      `-- Suite: ${commentText(input.suite.name)}`,
      `-- Inventory imported at: ${provenance.inventoryImportedAt ?? 'not available'}`,
      `-- Source files: ${provenance.files.map(commentText).join(', ') || 'none'}`,
      `-- Scenario IDs: ${provenance.scenarioIds.map(commentText).join(', ') || 'none'}`,
      `-- Versions: Supabase CLI ${SUPABASE_CLI_VERSION}, pgTAP ${PGTAP_VERSION} (verified ${DOCS_VERIFIED_ON}).`,
      '',
      'begin;',
      '',
      'create extension if not exists pgtap with schema extensions;',
      '',
      `select plan(${generated.length});`,
      '',
      ...preflightFor(preflightTables),
      '-- Fixtures run as the connection role before any role switch. The whole file rolls back.',
      'insert into auth.users (id, email)',
      'values',
      Array.from(authIds)
        .sort()
        .map((uuid) => {
          const id = Object.keys(IDENTITY_UUIDS).find((key) => IDENTITY_UUIDS[key] === uuid);
          return `  (${qLiteral(uuid)}, ${qLiteral(identityEmail(id ?? 'fixture-owner'))})`;
        })
        .join(',\n') + '',
      'on conflict (id) do nothing;',
    ];
    const rowStatements = Array.from(rowsByKey.values()).map((row) => row.insertSql);
    if (rowStatements.length > 0) {
      lines.push('', ...rowStatements);
    }
    let activeIdentity: string | null = null;
    for (const item of prepared) {
      if (item.scenario.identityId !== activeIdentity) {
        activeIdentity = item.scenario.identityId;
        const identity = identityById.get(activeIdentity);
        lines.push(
          '',
          `-- ${commentText(identity?.label ?? activeIdentity)} (${commentText(activeIdentity)})`,
          'reset role;',
          'reset request.jwt.claim.sub;',
          'set local role authenticated;',
          `set local request.jwt.claim.sub = ${qLiteral(
            IDENTITY_UUIDS[activeIdentity],
          )};`,
        );
      }
      lines.push('');
      const assertion = generated.find(
        (entry) => entry.scenarioId === item.scenario.id,
      )?.assertion;
      if (assertion) lines.push(assertion);
    }

    lines.push(
      '',
      'reset role;',
      'reset request.jwt.claim.sub;',
      '',
      'select * from finish();',
      'rollback;',
      '',
    );
    sql = lines.join('\n');
  }

  const slug = `${slugify(input.suite.name)}-${slugify(input.project.name)}`.slice(0, 80);
  const sqlFile: TestPackFile | null =
    generated.length > 0
      ? { name: `supabase/tests/${slug}_rls_test.sql`, contents: sql }
      : null;
  const fixtureOwners = Array.from(new Set(prepared.map((item) => item.ownerId))).sort();
  const readme = {
    name: `supabase/tests/${slug}_README.md`,
    contents: readmeFor(input, base, fixtureLines, authLines, fixtureOwners),
  };

  return { ...base, sqlFile, readme };
}
