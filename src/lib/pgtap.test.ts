import { describe, expect, it } from 'vitest';
import { IDENTITIES } from '../data/fixtures';
import { DEMO_SIMULATION_PROVENANCE } from './engine';
import {
  generateTestPack,
  IDENTITY_UUIDS,
  OTHER_USER_UUID,
  OWNER_FORWARD_RE,
  OWNER_REVERSED_RE,
} from './pgtap';
import { parseMigrationFiles } from './sqlImport';
import type { Operation, Project, Scenario, Suite } from './types';
import { expectDefined } from '../test/expectDefined';

const OWNER_TABLE_SQL = [
  'CREATE TABLE public.tasks (',
  '  id uuid PRIMARY KEY,',
  '  owner_id uuid NOT NULL REFERENCES auth.users(id),',
  '  title text NOT NULL,',
  '  done boolean DEFAULT false,',
  '  created_at timestamptz DEFAULT now()',
  ');',
  'ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;',
  'CREATE POLICY tasks_select ON public.tasks FOR SELECT TO authenticated',
  '  USING (owner_id = auth.uid());',
  'CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO authenticated',
  '  WITH CHECK (owner_id = auth.uid());',
  'CREATE POLICY tasks_update ON public.tasks FOR UPDATE TO authenticated',
  '  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());',
  'CREATE POLICY tasks_delete ON public.tasks FOR DELETE TO authenticated',
  '  USING (owner_id = auth.uid());',
].join('\n');

const createdAt = '2026-11-16T00:00:00.000Z';

function importedProject(sql = OWNER_TABLE_SQL, name = 'Order operations'): Project {
  const result = parseMigrationFiles([
    { name: '001_tasks.sql', size: sql.length, text: sql },
  ]);
  if (!result.inventory) throw new Error(result.errors.join(' '));
  result.inventory.importedAt = createdAt;
  return {
    id: 'proj-tasks',
    name,
    schema: 'public',
    description: 'Imported tasks.',
    template: 'imported',
    createdAt,
    tables: result.inventory.tables.map((table) => ({
      name: table.displayName,
      schema: table.schema,
      columns: table.columns.map((column) => ({ ...column })),
      policyCount: table.policies.length,
      rlsEnabled: table.rls === 'enabled',
      rlsState: table.rls,
      columnsComplete: table.columnsComplete,
      primaryKey: [...table.primaryKey],
    })),
    importedInventory: result.inventory,
  };
}

function suiteFor(project: Project): Suite {
  return {
    id: 'suite-tasks',
    projectId: project.id,
    name: 'Task isolation / pgTAP',
    description: 'Cross-user checks.',
    createdAt,
  };
}

let sequence = 0;
function scenario(
  input: Pick<Scenario, 'table' | 'operation' | 'identityId' | 'expected'> &
    Partial<Pick<Scenario, 'id' | 'suiteId' | 'projectId'>>,
): Scenario {
  sequence += 1;
  return {
    id: input.id ?? `scenario-${sequence}`,
    projectId: input.projectId ?? 'proj-tasks',
    suiteId: input.suiteId ?? 'suite-tasks',
    table: input.table,
    operation: input.operation,
    identityId: input.identityId,
    expected: input.expected,
    actual: 'not-run',
    evidence: 'none',
    rationale: '',
    evidenceNotes: '',
    origin: 'fixture',
    createdAt,
    flagged: false,
    observation: DEMO_SIMULATION_PROVENANCE,
  };
}

function packFor(scenarios: Scenario[], project = importedProject()) {
  return generateTestPack({
    project,
    suite: suiteFor(project),
    identities: IDENTITIES,
    scenarios,
    scenarioIds: scenarios.map((item) => item.id),
  });
}

const table = 'public.tasks';

const ownerSqlTop = (policies: string[]) =>
  [
    'CREATE TABLE public.tasks (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
    'ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;',
    ...policies,
  ].join('\n');
const oneAnon = (sql: string, operation: Operation) =>
  packFor([scenario({ table, operation, identityId: 'anon', expected: 'deny' })], importedProject(sql));

describe('pgTAP test pack generation', () => {
  it('generates authenticated RLS assertions inside one rollback transaction', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'INSERT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'UPDATE', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'UPDATE', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'DELETE', identityId: 'user-b', expected: 'deny' }),
    ];

    const pack = packFor(scenarios);
    expect(pack.status).toBe('generated');
    expect(pack.generated).toHaveLength(scenarios.length);
    expect(pack.excluded).toEqual([]);
    expect(pack.assertions).toBe(scenarios.length);
    expect(pack.sqlFile?.name).toMatch(/^supabase\/tests\/.*_rls_test\.sql$/);
    expect(pack.readme.name).toMatch(/^supabase\/tests\/.*_README\.md$/);

    const sql = pack.sqlFile?.contents ?? '';
    expect(sql).toContain('begin;');
    expect(sql).toContain('begin;\n\n-- Literals below double their single quotes and never use backslash escapes.\nset local standard_conforming_strings = on;');
    expect(sql).toContain('create extension if not exists pgtap with schema extensions;');
    expect(sql).toContain('select plan(7);');
    expect(sql).toContain('set local role authenticated;');
    expect(sql).toContain(
      `set local request.jwt.claim.sub = '${IDENTITY_UUIDS['user-a']}';`,
    );
    expect(sql).toContain('reset role;');
    expect(sql).toContain('reset request.jwt.claim.sub;');
    expect(sql).toContain('select * from finish();');
    expect(sql).toContain('rollback;');
    expect(sql).toContain('insert into auth.users (id, email)');
    expect(sql).toContain('on conflict (id) do nothing;');
    expect(sql).toContain('insert into "public"."tasks"');
    expect(sql).toContain('is_empty(');
    expect(sql).toContain('results_eq(');
    expect(sql).toContain("throws_ok(");
    expect(sql).toContain("'42501'");

    expect(sql).not.toContain('set local role service_role');
    expect(sql).not.toContain('service_role');
    expect(sql).not.toMatch(/password|secret|anon[_ -]?key|postgresql:\/\//i);
    expect(sql).not.toContain('commit;');
    expect(sql).not.toContain('drop table');
    expect(sql).not.toContain('truncate');

    const readme = pack.readme.contents;
    expect(readme).toContain('# pgTAP test pack');
    expect(readme).toContain('UNEXECUTED');
    expect(readme).toContain('supabase test db');
    expect(readme).toContain('supabase start');
    expect(readme).toContain('rollback');
    expect(readme).toContain('pgTAP 1.3.3');
    expect(readme).toContain('Supabase CLI 3.1.0');
    expect(readme).toContain('service_role');
    expect(readme).toContain('Cannot generate safely');
    expect(readme).toContain('user-a');
    expect(readme).toContain('user-b');
  });

  it('quotes identifiers and literals without creating executable comments', () => {
    const project = importedProject(
      [
        'CREATE TABLE public."odd""table" (',
        '  "id" uuid PRIMARY KEY,',
        '  owner_id uuid NOT NULL REFERENCES auth.users(id),',
        '  label text NOT NULL',
        ');',
        'ALTER TABLE public."odd""table" ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY read_own ON public."odd""table" FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
      ].join('\n'),
    );
    const oddTable = 'public.odd"table';
    const unsafeId = "O'Brien'; drop table customer_data; --\nsecond line";
    const scenarios = [
      scenario({
        id: unsafeId,
        table: oddTable,
        operation: 'SELECT',
        identityId: 'user-a',
        expected: 'allow',
      }),
    ];

    const pack = packFor(scenarios, project);
    const sql = pack.sqlFile?.contents ?? '';

    expect(pack.generated).toHaveLength(1);
    expect(sql).toContain('"public"."odd""table"');
    expect(sql).toContain('"id"');
    expect(sql).toContain('"label"');
    expect(sql).not.toMatch(/\n\s*drop table customer_data/i);
    const dangerousLines = sql
      .split('\n')
      .filter((line) => line.includes('drop table customer_data'));
    expect(dangerousLines.length).toBeGreaterThan(0);
    expect(
      dangerousLines.every(
        (line) => line.trimStart().startsWith('--') || line.trimStart().startsWith("'Scenario"),
      ),
    ).toBe(true);
    expect(sql).toContain("O''Brien");
  });

  it('separates identities and resets role and JWT claims between blocks', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'SELECT', identityId: 'editor', expected: 'allow' }),
    ];

    const sql = packFor(scenarios).sqlFile?.contents ?? '';
    const firstUser = sql.indexOf(`set local request.jwt.claim.sub = '${IDENTITY_UUIDS['user-a']}';`);
    const reset = sql.indexOf('reset role;', firstUser);
    const secondUser = sql.indexOf(
      `set local request.jwt.claim.sub = '${IDENTITY_UUIDS['user-b']}';`,
      reset,
    );
    expect(firstUser).toBeGreaterThan(-1);
    expect(reset).toBeGreaterThan(firstUser);
    expect(secondUser).toBeGreaterThan(reset);
    expect(sql.match(/set local role authenticated;/g)).toHaveLength(3);
    expect(sql.match(/reset role;/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sql.match(/reset request\.jwt\.claim\.sub;/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('excludes privileged identities and anon allow checks instead of faking a pass', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'service-role', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'anon', expected: 'allow' }),
    ];

    const pack = packFor(scenarios);
    expect(pack.generated).toEqual([]);
    expect(pack.status).toBe('empty');
    expect(pack.sqlFile).toBeNull();
    expect(pack.readme.contents).toContain('Cannot generate safely');

    const privileged = pack.excluded.find((item) => item.scenarioId === scenarios[0].id);
    expect(privileged?.code).toBe('privileged-role');
    expect(privileged?.reason).toMatch(/bypass/i);
    expect(privileged?.reason).toMatch(/not applicable|excluded/i);

    const anon = pack.excluded.find((item) => item.scenarioId === scenarios[1].id);
    expect(anon?.code).toBe('anon-allow-unsupported');
  });

  it('generates anon deny checks as role anon with no JWT subject', () => {
    const scenarios = (['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const).map((operation) =>
      scenario({ id: `anon-${operation}`, table, operation, identityId: 'anon', expected: 'deny' }),
    );
    const pack = packFor(scenarios);
    expect(pack.excluded).toEqual([]);
    expect(pack.generated).toHaveLength(4);
    const sql = pack.sqlFile?.contents ?? '';
    expect(sql).toContain('-- Anon visitor (anon)\nreset role;\nreset request.jwt.claim.sub;\nset local role anon;\n');
    expect(sql).not.toContain('set local request.jwt.claim.sub');
    expect(sql).not.toContain('undefined');
    expect(sql).toContain('select plan(4);');
    // The fixture row belongs to a real user, so an empty result is an RLS denial.
    expect(sql).toContain(`'${IDENTITY_UUIDS['user-a']}'`);
    const [select, insert, update, del] = pack.generated.map((item) => item.assertion);
    expect(select).toContain('is_empty(');
    expect(insert).toContain(
      `throws_ok(\n  $pgtap$insert into "public"."tasks" ("id", "owner_id", "title") values (`,
    );
    expect(insert).toContain(`'42501',\n  'new row violates row-level security policy for table "tasks"',`);
    expect(insert).not.toContain('returning');
    expect(update).toMatch(/lives_ok\(\n {2}\$pgtap\$do \$rls\$\n[\s\S]*\n {2}update "public"\."tasks" set "id" = "id" where "id" = '[0-9a-f-]+';\n/);
    expect(del).toMatch(/lives_ok\(\n {2}\$pgtap\$do \$rls\$\n[\s\S]*\n {2}delete from "public"\."tasks" where "id" = '[0-9a-f-]+';\n/);
    expect(update).not.toContain('returning');
    expect(del).not.toContain('returning');
    for (const item of pack.generated) expect(item.assertion).toContain('anonymous (anon, no JWT subject) denied');

    const readme = pack.readme.contents;
    expect(readme).toContain('| Anon visitor (`anon`) | none (role `anon`, subject claim cleared) |');
    expect(readme).toContain('permission denied for table');
    expect(readme).not.toContain('undefined');
  });

  it('applies only anon/public policies to anon and refuses non-owner anon policies', () => {
    const authOnlyOpen = ownerSqlTop([
      'CREATE POLICY open ON public.tasks FOR SELECT TO authenticated USING (true);',
      'CREATE POLICY own ON public.tasks FOR UPDATE TO authenticated USING (owner_id = auth.uid());',
    ]);
    expect(oneAnon(authOnlyOpen, 'SELECT').generated).toHaveLength(1);
    const anonOpen = ownerSqlTop([
      'CREATE POLICY own ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY open ON public.tasks FOR SELECT TO anon USING (true);',
    ]);
    expect(oneAnon(anonOpen, 'SELECT').excluded[0]?.code).toBe('deny-not-provable');
    const publicOpen = ownerSqlTop([
      'CREATE POLICY own ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY open ON public.tasks FOR INSERT WITH CHECK (true);',
    ]);
    expect(oneAnon(publicOpen, 'INSERT').excluded[0]?.code).toBe('deny-not-provable');
  });

  it('reports cannot-generate reasons for incomplete or ambiguous schemas', () => {
    const project = importedProject(
      [
        'CREATE TABLE public.open_table (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
        'ALTER TABLE public.open_table ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY open_read ON public.open_table FOR SELECT TO authenticated USING (true);',
        'CREATE TABLE public.no_rls (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
        'CREATE TABLE public.incomplete (',
        '  id uuid, owner_id uuid NOT NULL, note text',
        ');',
        'ALTER TABLE public.incomplete ENABLE ROW LEVEL SECURITY;',
        'ALTER TABLE public.incomplete DROP COLUMN note;',
        'CREATE POLICY own ON public.incomplete FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
        'CREATE TABLE public.string_key (id text PRIMARY KEY, owner_id uuid NOT NULL);',
        'ALTER TABLE public.string_key ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY own ON public.string_key FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
        'CREATE TABLE public.custom_type (',
        '  id uuid PRIMARY KEY, owner_id uuid NOT NULL, state mood NOT NULL',
        ');',
        'ALTER TABLE public.custom_type ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY own ON public.custom_type FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
        'CREATE TABLE public.linked (',
        '  id uuid PRIMARY KEY, owner_id uuid NOT NULL, profile_id uuid NOT NULL REFERENCES public.profiles(id)',
        ');',
        'ALTER TABLE public.linked ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY own ON public.linked FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
      ].join('\n'),
    );

    const cases: [Operation, string, Scenario['expected'], string][] = [
      ['SELECT', 'public.missing', 'allow', 'table-not-imported'],
      ['SELECT', 'public.no_rls', 'allow', 'rls-not-enabled'],
      ['SELECT', 'public.incomplete', 'allow', 'columns-incomplete'],
      ['SELECT', 'public.string_key', 'allow', 'primary-key-unsupported'],
      ['SELECT', 'public.custom_type', 'allow', 'fixture-column-unknown'],
      ['SELECT', 'public.linked', 'allow', 'foreign-key-unknown'],
      ['SELECT', 'public.open_table', 'allow', 'owner-not-provable'],
      ['SELECT', 'public.open_table', 'deny', 'deny-not-provable'],
    ];
    const scenarios = cases.map(([operation, target, expected], index) =>
      scenario({
        id: `case-${index}`,
        table: target,
        operation,
        identityId: 'user-a',
        expected,
      }),
    );

    const pack = packFor(scenarios, project);
    expect(pack.generated).toEqual([]);
    for (const [, , , code] of cases) {
      expect(pack.excluded.map((item) => item.code)).toContain(code);
    }
    for (const excluded of pack.excluded) {
      expect(excluded.reason.length).toBeGreaterThan(12);
    }
  });

  it('owns cross-user fixtures with the other configured identity', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'UPDATE', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'DELETE', identityId: 'user-b', expected: 'deny' }),
    ];

    const pack = packFor(scenarios);
    expect(pack.generated).toHaveLength(scenarios.length);
    const sql = pack.sqlFile?.contents ?? '';
    const ownerA = IDENTITY_UUIDS['user-a'];
    const fixtureRows = sql
      .split('\n')
      .filter((line) => line.startsWith('insert into "public"."tasks"'));
    expect(fixtureRows).toHaveLength(1);
    expect(fixtureRows[0]).toContain(`'${ownerA}'`);
    expect(sql).not.toContain(OTHER_USER_UUID);
    expect(pack.readme.contents).toContain(ownerA);

    const insertDeny =
      packFor([
        scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
      ]).generated[0]?.assertion ?? '';
    expect(insertDeny).toContain(`'${ownerA}'`);
    expect(insertDeny).toContain('throws_ok(');
  });

  it('generates DELETE allow checks that roll the delete back with a sentinel', () => {
    const pack = packFor([
      scenario({ id: 'del', table, operation: 'DELETE', identityId: 'user-a', expected: 'allow' }),
      scenario({ id: 'sel', table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
    ]);
    expect(pack.excluded).toEqual([]);
    const [del] = pack.generated.map((item) => item.assertion);
    const row = pack.sqlFile?.contents.match(/insert into "public"\."tasks" \("id"[^)]*\) values \('([0-9a-f-]+)'/)?.[1];
    expect(row).toBeDefined();
    expect(del).toBe(
      [
        'select lives_ok(',
        '  $pgtap$do $rls$',
        'declare',
        '  affected integer;',
        'begin',
        `  delete from "public"."tasks" where "id" = '${row}';`,
        '  get diagnostics affected = row_count;',
        '  if affected <> 1 then',
        "    raise exception 'permitted DELETE affected % rows, expected 1', affected;",
        '  end if;',
        "  raise exception using errcode = 'P0001', message = 'rlspect: roll back permitted DELETE';",
        "exception when sqlstate 'P0001' then",
        "  if sqlerrm <> 'rlspect: roll back permitted DELETE' then",
        '    raise;',
        '  end if;',
        'end',
        '$rls$',
        '$pgtap$,',
        "  'Scenario del: a permitted DELETE removes exactly the owner row (rolled back inside the check).'",
        ');',
      ].join('\n'),
    );
    expect(pack.sqlFile?.contents.match(/Scenario del:/g)).toHaveLength(1);
  });

  it('preflights table existence, table type and RLS before fixtures', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
      scenario({ table, operation: 'INSERT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
    ];

    const pack = packFor(scenarios);
    const sql = pack.sqlFile?.contents ?? '';

    expect(pack.assertions).toBe(4);
    expect(sql).toContain('select plan(4);');
    expect(sql).toContain('pg_catalog.pg_class');
    expect(sql).toContain('pg_catalog.pg_namespace');
    expect(sql).toContain('relrowsecurity');
    expect(sql).toContain('relforcerowsecurity');
    expect(sql).toContain('pg_catalog.pg_roles');
    expect(sql).toContain("rolname = 'authenticated'");
    expect(sql).toContain('rolsuper');
    expect(sql).toContain('rolbypassrls');
    expect(sql).toContain('pg_has_role');
    expect(sql).toContain('effectively owns');
    expect(sql).toContain('row level security is not forced');
    expect(sql).toContain('SUPERUSER or BYPASSRLS');
    expect(sql).toContain('pg_catalog.pg_trigger');
    expect(sql).toContain('tgisinternal');
    expect(sql).toContain('tgenabled');
    expect(sql).toContain('user-defined trigger');
    expect(sql).toContain('pg_catalog.pg_rewrite');
    expect(sql).toContain('rewrite rule');
    expect(sql).toContain("relkind");
    expect(sql).toContain('raise exception');
    expect(sql).toContain('row level security is disabled');
    expect(sql).toContain("c.relname = 'tasks'");
    expect(sql).toContain("n.nspname = 'public'");

    const preflight = sql.indexOf('RLSpect preflight');
    const plan = sql.indexOf('select plan(4);');
    const fixtures = sql.indexOf('insert into auth.users');
    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeGreaterThan(plan);
    expect(fixtures).toBeGreaterThan(preflight);
    expect(sql.slice(preflight, fixtures)).not.toContain('select ok(');
    expect(sql.slice(preflight, fixtures)).not.toContain('select is(');
  });

  it('emits one preflight per distinct table and quotes unsafe names', () => {
    const project = importedProject(
      [
        'CREATE TABLE public."odd""table" (',
        '  id uuid PRIMARY KEY,',
        '  owner_id uuid NOT NULL REFERENCES auth.users(id)',
        ');',
        'ALTER TABLE public."odd""table" ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY odd_read_own ON public."odd""table" FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
        'CREATE TABLE public.second (',
        '  id uuid PRIMARY KEY,',
        '  owner_id uuid NOT NULL REFERENCES auth.users(id)',
        ');',
        'ALTER TABLE public.second ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY second_read_own ON public.second FOR SELECT TO authenticated',
        '  USING (owner_id = auth.uid());',
      ].join('\n'),
    );

    const pack = packFor(
      [
        scenario({ table: 'public.odd"table', operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
        scenario({ table: 'public.odd"table', operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
        scenario({ table: 'public.second', operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      ],
      project,
    );
    const sql = pack.sqlFile?.contents ?? '';

    expect(pack.generated).toHaveLength(3);
    expect(sql.match(/do \$rls_preflight\$/g)?.length).toBe(2);
    expect(sql).toContain(`c.relname = 'odd"table'`);
    expect(sql).toContain(`c.relname = 'second'`);
    expect(sql).not.toContain('drop table customer_data');
  });

  it('chooses a collision-free dollar-quote delimiter for the preflight block', () => {
    const tableName = 'probe$rls_preflight$';
    const project = importedProject(
      [
        `CREATE TABLE public."${tableName}" (`,
        '  id uuid PRIMARY KEY,',
        '  owner_id uuid NOT NULL REFERENCES auth.users(id)',
        ');',
        `ALTER TABLE public."${tableName}" ENABLE ROW LEVEL SECURITY;`,
        `CREATE POLICY probe_read_own ON public."${tableName}" FOR SELECT TO authenticated`,
        '  USING (owner_id = auth.uid());',
      ].join('\n'),
    );
    const scenarios = [
      scenario({
        table: `public.${tableName}`,
        operation: 'SELECT',
        identityId: 'user-a',
        expected: 'allow',
      }),
    ];
    const sql = packFor(scenarios, project).sqlFile?.contents ?? '';

    expect(sql).toContain(`"public"."${tableName}"`);
    const preflight = sql.indexOf('-- RLSpect preflight');
    expect(preflight).toBeGreaterThan(-1);
    const wrapper = /do (\$[A-Za-z_][A-Za-z0-9_]*\$)/.exec(sql.slice(preflight));
    expect(wrapper).not.toBeNull();
    const delimiter = wrapper?.[1] ?? '';
    expect(delimiter).not.toBe('$rls_preflight$');

    const opening = sql.indexOf(`do ${delimiter}`, preflight);
    const closing = sql.indexOf(`${delimiter};`, opening + delimiter.length);
    expect(opening).toBeGreaterThan(-1);
    expect(closing).toBeGreaterThan(opening);
    const body = sql.slice(opening + `do ${delimiter}`.length, closing);
    expect(body).toContain('$rls_preflight$');
    expect(body).not.toContain(delimiter);
    expect(packFor(scenarios, project).sqlFile?.contents).toBe(sql);
  });

  it('preflights user-defined triggers on the table and descendant partitions', () => {
    const sql = packFor([
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
    ]).sqlFile?.contents ?? '';

    expect(sql).toContain('with recursive descendants');
    expect(sql).toContain('pg_catalog.pg_inherits');
    expect(sql).toContain('join descendants');
    expect(sql).toContain('v_trigger_relation');
    expect(sql).toContain('not t.tgisinternal');
    expect(sql).toContain("t.tgenabled <> 'D'");
    expect(sql).toContain(
      'or a descendant relation has an enabled user-defined trigger',
    );
  });

  it('checks the acting role privileges that a deny INSERT must not confuse with RLS', () => {
    const pack = packFor([
      scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
    ]);
    const sql = pack.sqlFile?.contents ?? '';

    expect(sql).toContain('has_schema_privilege(');
    expect(sql).toContain('has_column_privilege(');
    expect(sql).toContain("'INSERT'");
    expect(sql).toContain("'owner_id'");
    expect(sql).toContain("'title'");
    expect(sql).toContain('has_sequence_privilege(');
    expect(sql).toContain('permission denied for table');

    const preflight = sql.indexOf('RLSpect preflight');
    const fixtures = sql.indexOf('insert into auth.users');
    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeLessThan(fixtures);
  });

  it('matches a denied INSERT on the exact row-level security WITH CHECK error', () => {
    const assertion = packFor([
      scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
    ]).generated[0]?.assertion;

    expect(assertion).toContain('throws_ok(');
    expect(assertion).toContain("'42501'");
    expect(assertion).toContain(
      `'new row violates row-level security policy for table "tasks"'`,
    );
    expect(assertion).not.toContain('null,');
  });

  it('excludes scenarios that belong to another project or suite', () => {
    const own = scenario({
      table,
      operation: 'SELECT',
      identityId: 'user-a',
      expected: 'allow',
    });
    const foreignProject = scenario({
      table,
      operation: 'SELECT',
      identityId: 'user-b',
      expected: 'deny',
      projectId: 'proj-other',
    });
    const foreignSuite = scenario({
      table,
      operation: 'SELECT',
      identityId: 'user-b',
      expected: 'deny',
      suiteId: 'suite-other',
    });

    const pack = packFor([own, foreignProject, foreignSuite]);
    const sql = pack.sqlFile?.contents ?? '';

    expect(pack.generated.map((item) => item.scenarioId)).toEqual([own.id]);
    expect(pack.assertions).toBe(1);
    expect(pack.excluded.map((item) => item.code)).toEqual([
      'foreign-scenario',
      'foreign-scenario',
    ]);
    expect(pack.provenance.scenarioIds).toEqual([own.id]);
    expect(sql).not.toContain(foreignProject.id);
    expect(sql).not.toContain(foreignSuite.id);
  });

  it('is deterministic and ships no secrets or database URLs', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' }),
    ];
    const first = packFor(scenarios);
    const second = packFor(scenarios);
    expect(first.sqlFile?.contents).toBe(second.sqlFile?.contents);
    expect(first.readme.contents).toBe(second.readme.contents);

    const sql = first.sqlFile?.contents ?? '';
    expect(sql).not.toMatch(/(?:password|secret|api[_-]?key|jwt_secret)=/i);
    expect(sql).not.toMatch(/https?:\/\//i);
    expect(sql).not.toContain('DATABASE_URL');
    expect(sql).toContain('-- UNEXECUTED');
  });
});

describe('pgTAP generator: PostgreSQL RLS semantics', () => {
  const ownerB = IDENTITY_UUIDS['user-b'];
  const ownerSql = (policies: string[], extraColumns = '') =>
    [
      'CREATE TABLE public.tasks (',
      `  id uuid PRIMARY KEY, owner_id uuid NOT NULL${extraColumns}`,
      ');',
      'ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;',
      ...policies,
    ].join('\n');
  const one = (
    sql: string,
    operation: Operation,
    expected: Scenario['expected'],
    identityId = expected === 'allow' ? 'user-a' : 'user-b',
  ) => packFor([scenario({ table, operation, identityId, expected })], importedProject(sql));

  it('proves a denied INSERT by the exact RLS message, not SQLSTATE 42501 alone', () => {
    const assertion = packFor([
      scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
    ]).generated[0].assertion;
    expect(assertion).toContain(`'42501',\n  'new row violates row-level security policy for table "tasks"',`);
    expect(assertion).not.toContain('null');
    expect(assertion).not.toContain('returning');
    expect(assertion).toContain('cross-user denied INSERT');
  });

  it('labels every deny assertion as cross-user', () => {
    const pack = packFor(
      (['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const).map((operation) =>
        scenario({ table, operation, identityId: 'user-b', expected: 'deny' }),
      ),
    );
    expect(pack.generated).toHaveLength(4);
    for (const item of pack.generated) expect(item.assertion).toMatch(/cross-user denied/);
    expect(pack.readme.contents).toMatch(/cross-user deny/);
  });

  it('accepts (select auth.uid()), reversed and pg_dump-quoted owner comparisons', () => {
    const variants = [
      '((select auth.uid()) = owner_id)',
      '(auth.uid() = owner_id)',
      '("owner_id" = "auth"."uid"())',
      '("owner_id" = ( SELECT "auth"."uid"() AS "uid"))',
      '(( SELECT auth.uid() AS uid) = tasks.owner_id)',
    ];
    for (const expression of variants) {
      const pack = one(
        ownerSql([`CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING ${expression};`]),
        'SELECT',
        'allow',
      );
      expect(pack.excluded, expression).toEqual([]);
    }
    const quotedOther = one(
      ownerSql([`CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING ("owner_id" = "AUTH"."uid"());`]),
      'SELECT',
      'allow',
    );
    expect(quotedOther.excluded[0]?.code).toBe('owner-not-provable');
  });

  it('uses USING as the new-row check for FOR ALL policies without WITH CHECK', () => {
    const sql = ownerSql(['CREATE POLICY own ON public.tasks TO authenticated USING (owner_id = auth.uid());']);
    expect(one(sql, 'INSERT', 'deny').generated).toHaveLength(1);
    expect(one(sql, 'INSERT', 'allow').generated).toHaveLength(1);
    expect(one(sql, 'UPDATE', 'allow').generated).toHaveLength(1);

    const looseCheck = ownerSql([
      'CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY u ON public.tasks FOR UPDATE TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY u2 ON public.tasks FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (true);',
    ]);
    expect(one(looseCheck, 'UPDATE', 'allow').excluded[0]?.code).toBe('owner-not-provable');
  });

  it('requires an owner SELECT policy for INSERT/UPDATE allow checks that read rows back', () => {
    const writeOnly = ownerSql([
      'CREATE POLICY i ON public.tasks FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());',
      'CREATE POLICY u ON public.tasks FOR UPDATE TO authenticated USING (owner_id = auth.uid());',
    ]);
    expect(one(writeOnly, 'INSERT', 'allow').excluded[0]?.code).toBe('select-visibility-unproven');
    expect(one(writeOnly, 'UPDATE', 'allow').excluded[0]?.code).toBe('select-visibility-unproven');
    expect(one(writeOnly, 'INSERT', 'deny').generated).toHaveLength(1);
    const deleteOnly = ownerSql([
      'CREATE POLICY d ON public.tasks FOR DELETE TO authenticated USING (owner_id = auth.uid());',
    ]);
    expect(one(deleteOnly, 'DELETE', 'allow').excluded[0]?.code).toBe('select-visibility-unproven');
    const restrictiveDelete = ownerSql([
      'CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY d ON public.tasks FOR DELETE TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY r ON public.tasks AS RESTRICTIVE FOR DELETE TO authenticated USING (true);',
    ]);
    expect(one(restrictiveDelete, 'DELETE', 'allow').excluded[0]?.code).toBe('restrictive-policy');

    const restrictiveSelect = ownerSql([
      'CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY r ON public.tasks AS RESTRICTIVE FOR SELECT TO authenticated USING (true);',
      'CREATE POLICY i ON public.tasks FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());',
    ]);
    expect(one(restrictiveSelect, 'INSERT', 'allow').excluded[0]?.code).toBe('select-visibility-unproven');
  });

  it('fits text fixtures to declared varchar/char lengths and refuses array columns', () => {
    const select = ['CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());'];
    const sized = one(
      ownerSql(select, ', code varchar(3) NOT NULL, tag character varying (2) NOT NULL, flag char(1) NOT NULL, note character(12) NOT NULL'),
      'SELECT',
      'allow',
    );
    expect(sized.excluded).toEqual([]);
    expect(sized.sqlFile?.contents).toMatch(/\("id", "owner_id", "code", "tag", "flag", "note"\) values \('[^']+', '[^']+', 'fix', 'fi', 'f', 'fixture'\);/);
    const arrays = one(ownerSql(select, ', tags text[] NOT NULL'), 'SELECT', 'allow');
    expect(arrays.excluded[0]?.code).toBe('fixture-column-unknown');
    expect(sized.readme.contents).toContain('CHECK,\nUNIQUE and exclusion constraints');
  });

  it('escapes pipes and newlines in generated README cells', () => {
    const pack = packFor([
      scenario({ id: 'a|b\n| injected |', table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
      scenario({ id: 'x|y', table: 'public.no|pe\n- fake', operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
    ]);
    const readme = pack.readme.contents;
    expect(readme).toContain('| a\\|b \\| injected \\| | tasks | SELECT | user-a | allow |');
    expect(readme).toContain('- **x\\|y** (SELECT on public.no\\|pe - fake, user-a)');
    expect(readme).not.toContain('\n- fake');
  });

  it('asserts in the same UPDATE allow check that an ownership hijack is rejected', () => {
    const pack = packFor([
      scenario({ id: 'upd', table, operation: 'UPDATE', identityId: 'user-a', expected: 'allow' }),
    ]);
    expect(pack.assertions).toBe(1);
    const assertion = pack.generated[0].assertion;
    expect(assertion).toMatch(/^select lives_ok\(\n {2}\$pgtap\$do \$rls\$\n/);
    expect(assertion).toContain(`set "owner_id" = '${ownerB}' where "id" = `);
    expect(assertion).toContain('exception when insufficient_privilege then');
    expect(assertion).toContain(`if sqlerrm = 'new row violates row-level security policy for table "tasks"' then`);
    expect(assertion).toContain('get diagnostics affected = row_count;');
    expect(assertion).toContain("'Scenario upd: a permitted UPDATE affects the owner row, and WITH CHECK rejects");
    expect(pack.sqlFile?.contents).toContain(`('${ownerB}', 'pgtap-user-b@example.invalid')`);
  });

  it('picks a dollar tag that the table name cannot close', () => {
    const sql = [
      'CREATE TABLE public."x$rls$y" (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
      'ALTER TABLE public."x$rls$y" ENABLE ROW LEVEL SECURITY;',
      'CREATE POLICY s ON public."x$rls$y" FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      'CREATE POLICY u ON public."x$rls$y" FOR UPDATE TO authenticated USING (owner_id = auth.uid());',
    ].join('\n');
    const pack = packFor(
      [scenario({ table: 'public.x$rls$y', operation: 'UPDATE', identityId: 'user-a', expected: 'allow' })],
      importedProject(sql),
    );
    const assertion = pack.generated[0].assertion;
    expect(assertion).toContain('do $rls1$');
    expect(assertion.trimEnd().endsWith(");")).toBe(true);
  });

  it('inserts the synthetic fixture owner into auth.users when an auth FK column uses it', () => {
    const sql = ownerSql(
      [
        'CREATE POLICY s ON public.tasks FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      ],
      ', reviewer_id uuid NOT NULL REFERENCES auth.users(id)',
    );
    const contents = one(sql, 'SELECT', 'allow').sqlFile?.contents ?? '';
    expect(contents).toContain(`'${OTHER_USER_UUID}'`);
    expect(contents).toContain(`('${OTHER_USER_UUID}', 'pgtap-fixture-owner@example.invalid')`);
  });

  it('refuses to guess between tables whose dotted display names collide', () => {
    const sql = [
      'CREATE TABLE a."b.c" (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
      'CREATE TABLE "a.b".c (id uuid PRIMARY KEY, owner_id uuid NOT NULL);',
    ].join('\n');
    const pack = packFor(
      [scenario({ table: 'a.b.c', operation: 'SELECT', identityId: 'user-a', expected: 'allow' })],
      importedProject(sql),
    );
    expect(pack.excluded[0]?.code).toBe('table-not-imported');
    expect(pack.excluded[0]?.reason).toMatch(/more than one/);
  });

  it('routes the inventory timestamp through comment sanitisation', () => {
    const project = importedProject();
    expectDefined(project.importedInventory, 'imported inventory').importedAt = '2026-11-16\nselect 1; --';
    const sql =
      packFor([scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' })], project)
        .sqlFile?.contents ?? '';
    expect(sql).toContain('-- Inventory imported at: 2026-11-16 select 1; --');
    expect(sql).not.toMatch(/\nselect 1; --/);
  });

  it('excludes tables named in a DDL DO block', () => {
    const sql = `${OWNER_TABLE_SQL}\nDO $$ BEGIN EXECUTE 'alter table public.tasks disable row level security'; END $$;`;
    const pack = packFor(
      [scenario({ table, operation: 'SELECT', identityId: 'user-b', expected: 'deny' })],
      importedProject(sql),
    );
    expect(pack.excluded[0]?.code).toBe('columns-incomplete');
  });
});

describe('pgTAP generator: no vacuous deny', () => {
  const ops = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
  const PROFILES_SQL = [
    'CREATE TABLE public.profiles (',
    '  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,',
    '  display_name text NOT NULL',
    ');',
    'ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;',
    'CREATE POLICY p_sel ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());',
    'CREATE POLICY p_ins ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());',
    'CREATE POLICY p_upd ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid());',
    'CREATE POLICY p_del ON public.profiles FOR DELETE TO authenticated USING (id = auth.uid());',
  ].join('\n');
  const profiles = 'public.profiles';
  const description = (assertion: string) => /\n {2}'(Scenario [^\n]*)'\n\);$/.exec(assertion)?.[1] ?? '';

  it('targets the inserted fixture row when the owner column is the primary key', () => {
    const a = IDENTITY_UUIDS['user-a'];
    const b = IDENTITY_UUIDS['user-b'];
    const scenarios = ops.flatMap((operation) => [
      scenario({ id: `a-${operation}`, table: profiles, operation, identityId: 'user-a', expected: 'allow' }),
      scenario({ id: `b-${operation}`, table: profiles, operation, identityId: 'user-b', expected: 'deny' }),
      scenario({ id: `anon-${operation}`, table: profiles, operation, identityId: 'anon', expected: 'deny' }),
    ]);
    const pack = packFor(scenarios, importedProject(PROFILES_SQL));
    // user-a already owns the fixture row, so its permitted INSERT would hit the primary key.
    expect(pack.excluded.map((item) => [item.scenarioId, item.code])).toEqual([
      ['a-INSERT', 'primary-key-unsupported'],
    ]);
    const sql = pack.sqlFile?.contents ?? '';
    const inserted = sql
      .split('\n')
      .filter((line) => line.startsWith('insert into "public"."profiles"'))
      .map((line) => /values \('([0-9a-f-]+)', 'fixture'\);$/.exec(line)?.[1]);
    expect(inserted).toEqual([a]);
    expect(sql).toContain(`where "id" = '${a}') then`);
    for (const item of pack.generated) {
      const targets = Array.from(item.assertion.matchAll(/where "id" = '([0-9a-f-]+)'/g), (m) => m[1]);
      if (item.operation === 'INSERT') {
        // The deny INSERT writes the other user's id, which RLS must reject first.
        expect(item.assertion).toContain(`values ('${a}', 'fixture')`);
        continue;
      }
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets) expect(target).toBe(a);
    }
    // The ownership hijack moves the row to user-b's id and must be rejected by RLS.
    expect(pack.generated.find((item) => item.scenarioId === 'a-UPDATE')?.assertion).toContain(
      `set "id" = '${b}' where "id" = '${a}'`,
    );
  });

  it('keeps one owner==PK row per user and generates a permitted INSERT only without a clash', () => {
    const a = IDENTITY_UUIDS['user-a'];
    const b = IDENTITY_UUIDS['user-b'];
    const pack = packFor(
      [
        scenario({ id: 'sel-b', table: profiles, operation: 'SELECT', identityId: 'user-b', expected: 'allow' }),
        scenario({ id: 'sel-a', table: profiles, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
        scenario({ id: 'del-a', table: profiles, operation: 'DELETE', identityId: 'user-a', expected: 'deny' }),
        scenario({ id: 'ins-ed', table: profiles, operation: 'INSERT', identityId: 'editor', expected: 'allow' }),
        scenario({ id: 'ins-ed2', table: profiles, operation: 'INSERT', identityId: 'editor', expected: 'allow' }),
      ],
      importedProject(PROFILES_SQL),
    );
    expect(pack.excluded.map((item) => item.scenarioId)).toEqual(['ins-ed2']);
    const sql = pack.sqlFile?.contents ?? '';
    const inserted = sql
      .split('\n')
      .filter((line) => line.startsWith('insert into "public"."profiles"'))
      .map((line) => /values \('([0-9a-f-]+)'/.exec(line)?.[1]);
    expect(inserted).toEqual([b, a]);
    // user-a's deny DELETE targets user-b's row, whose id is user-b's UUID.
    expect(pack.generated.find((item) => item.scenarioId === 'del-a')?.assertion).toContain(
      `delete from "public"."profiles" where "id" = '${b}';`,
    );
    expect(pack.generated.find((item) => item.scenarioId === 'ins-ed')?.assertion).toContain(
      `values ('${IDENTITY_UUIDS.editor}', 'fixture') returning 1`,
    );
    expect(sql.match(/select plan\((\d+)\);/)?.[1]).toBe('4');
  });

  it('aborts setup unless every targeted fixture row exists, before any role switch', () => {
    const sql =
      packFor([
        scenario({ table, operation: 'SELECT', identityId: 'user-a', expected: 'allow' }),
        scenario({ table, operation: 'DELETE', identityId: 'user-b', expected: 'deny' }),
      ]).sqlFile?.contents ?? '';
    const rowIds = Array.from(
      sql.matchAll(/^insert into "public"\."tasks" \("id"[^)]*\) values \('([0-9a-f-]+)'/gm),
      (m) => m[1],
    );
    expect(rowIds).toHaveLength(1);
    const check = sql.indexOf(
      `if not exists (select 1 from "public"."tasks" where "id" = '${rowIds[0]}') then`,
    );
    expect(check).toBeGreaterThan(sql.indexOf(`values ('${rowIds[0]}'`));
    expect(check).toBeLessThan(sql.indexOf('set local role'));
    expect(sql).toContain(`raise exception '%', 'RLSpect fixture row ${rowIds[0]} is missing from tasks';`);
  });

  it('rolls back a denied UPDATE/DELETE that wrongly succeeds and fails the assertion', () => {
    const pack = packFor(
      (['UPDATE', 'DELETE'] as const).map((operation) =>
        scenario({ table, operation, identityId: 'user-b', expected: 'deny' }),
      ),
    );
    for (const item of pack.generated) {
      expect(item.assertion.startsWith('select lives_ok(\n  $pgtap$do $rls$\n')).toBe(true);
      expect(item.assertion).toContain('  get diagnostics affected = row_count;\n  if affected <> 0 then\n');
      expect(item.assertion).toContain(`    raise exception 'denied ${item.operation} affected % rows, expected 0', affected;`);
      // No handler: the failure must escape to lives_ok, whose subtransaction undoes the write.
      expect(item.assertion).not.toContain('exception when');
      expect(item.assertion).not.toContain('is_empty');
      expect(item.assertion).not.toContain('returning');
    }
  });

  it('names every deny assertion "denied"/"deny" and no allow assertion either word', () => {
    // Contract with the RLS-disabled mutation run, which finds denies by description.
    const scenarios = ops.flatMap((operation) => [
      scenario({ id: `allow-${operation}`, table, operation, identityId: 'user-a', expected: 'allow' }),
      scenario({ id: `xuser-${operation}`, table, operation, identityId: 'user-b', expected: 'deny' }),
      scenario({ id: `anon-${operation}`, table, operation, identityId: 'anon', expected: 'deny' }),
    ]);
    const pack = packFor(scenarios);
    expect(pack.excluded).toEqual([]);
    expect(pack.generated).toHaveLength(12);
    for (const item of pack.generated) {
      const text = description(item.assertion);
      expect(text.startsWith(`Scenario ${item.scenarioId}: `)).toBe(true);
      expect(/den(?:y|ied)/i.test(text)).toBe(item.expected === 'deny');
    }
  });
});

describe('pgTAP generator: owner-check patterns', () => {
  /** Case-insensitive keyword without the `i` flag, so quoted identifiers stay exact. */
  function keyword(word: string): string {
    return Array.from(word, (char) => `[${char.toLowerCase()}${char.toUpperCase()}]`).join('');
  }
  const authUid = `(?:"auth"|${keyword('auth')})\\s*\\.\\s*(?:"uid"|${keyword('uid')})\\s*\\(\\s*\\)`;
  const authUidSide = `(?:${authUid}|\\(\\s*${keyword('select')}\\s+${authUid}(?:\\s+${keyword('as')}\\s+(?:"uid"|${keyword('uid')}))?\\s*\\))`;
  const columnSide =
    '(?:(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)\\s*\\.\\s*)?(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))';

  it('keeps the literal patterns in step with their readable parts', () => {
    expect(OWNER_FORWARD_RE.source).toBe(`^${columnSide}\\s*=\\s*${authUidSide}$`);
    expect(OWNER_REVERSED_RE.source).toBe(`^${authUidSide}\\s*=\\s*${columnSide}$`);
  });

  it('matches owner checks in both orders and in pg_dump form', () => {
    expect(OWNER_FORWARD_RE.exec('owner_id = auth.uid()')?.[2]).toBe('owner_id');
    expect(OWNER_FORWARD_RE.exec('t."Owner" = (select auth.uid())')?.[1]).toBe('Owner');
    expect(OWNER_REVERSED_RE.exec('( SELECT "auth"."uid"() AS "uid") = user_id')?.[2]).toBe('user_id');
    expect(OWNER_FORWARD_RE.exec('owner_id = AUTH.UID()')?.[2]).toBe('owner_id');
    expect(OWNER_FORWARD_RE.test('owner_id = "AUTH"."uid"()')).toBe(false);
  });
});
