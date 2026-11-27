import { describe, expect, it } from 'vitest';
import { IDENTITIES } from '../data/fixtures';
import { DEMO_SIMULATION_PROVENANCE } from './engine';
import { generateTestPack, IDENTITY_UUIDS, OTHER_USER_UUID } from './pgtap';
import { parseMigrationFiles } from './sqlImport';
import type { Operation, Project, Scenario, Suite } from './types';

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
    expect(pack.readme?.name).toMatch(/^supabase\/tests\/.*_README\.md$/);

    const sql = pack.sqlFile?.contents ?? '';
    expect(sql).toContain('begin;');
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

    const readme = pack.readme?.contents ?? '';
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

  it('excludes privileged and anonymous identities instead of faking a pass', () => {
    const scenarios = [
      scenario({ table, operation: 'SELECT', identityId: 'service-role', expected: 'allow' }),
      scenario({ table, operation: 'SELECT', identityId: 'anon', expected: 'deny' }),
    ];

    const pack = packFor(scenarios);
    expect(pack.generated).toEqual([]);
    expect(pack.status).toBe('empty');
    expect(pack.sqlFile).toBeNull();
    expect(pack.readme?.contents).toContain('Cannot generate safely');

    const privileged = pack.excluded.find((item) => item.scenarioId === scenarios[0].id);
    expect(privileged?.code).toBe('privileged-role');
    expect(privileged?.reason).toMatch(/bypass/i);
    expect(privileged?.reason).toMatch(/not applicable|excluded/i);

    const anon = pack.excluded.find((item) => item.scenarioId === scenarios[1].id);
    expect(anon?.code).toBe('anon-grants-unknown');
    expect(anon?.reason).toMatch(/grant|privilege/i);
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
    expect(pack.readme?.contents).toContain(ownerA);

    const insertDeny =
      packFor([
        scenario({ table, operation: 'INSERT', identityId: 'user-b', expected: 'deny' }),
      ]).generated[0]?.assertion ?? '';
    expect(insertDeny).toContain(`'${ownerA}'`);
    expect(insertDeny).toContain('throws_ok(');
  });

  it('does not generate DELETE allow checks that would invalidate later fixtures', () => {
    const pack = packFor([
      scenario({ table, operation: 'DELETE', identityId: 'user-a', expected: 'allow' }),
    ]);
    expect(pack.generated).toEqual([]);
    expect(pack.excluded[0].code).toBe('delete-allow-unsupported');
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
    expect(first.readme?.contents).toBe(second.readme?.contents);

    const sql = first.sqlFile?.contents ?? '';
    expect(sql).not.toMatch(/(?:password|secret|api[_-]?key|jwt_secret)=/i);
    expect(sql).not.toMatch(/https?:\/\//i);
    expect(sql).not.toContain('DATABASE_URL');
    expect(sql).toContain('-- UNEXECUTED');
  });
});
