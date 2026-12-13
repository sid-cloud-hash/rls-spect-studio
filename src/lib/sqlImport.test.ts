import { describe, expect, it } from 'vitest';
import { splitSqlStatements, tokenizeStatement } from './sql/tokenize';
import {
  SQL_IMPORT_LIMITS,
  parseMigrationFiles,
  suggestChecks,
} from './sqlImport';
import type { ImportedInventory, MigrationFileInput } from './types';
import { expectDefined } from '../test/expectDefined';

function file(text: string, name = '001_init.sql'): MigrationFileInput {
  return { name, size: new TextEncoder().encode(text).length, text };
}

function parse(text: string, name = '001_init.sql'): ImportedInventory {
  const result = parseMigrationFiles([file(text, name)]);
  expect(result.errors).toEqual([]);
  return expectDefined(result.inventory, 'parsed inventory');
}

function tableByName(inventory: ImportedInventory, displayName: string) {
  const table = inventory.tables.find((item) => item.displayName === displayName);
  return expectDefined(table, `table ${displayName}`);
}

describe('SQL statement splitting and tokenization', () => {
  it('skips comments and keeps statements intact across multiline input', () => {
    const sql = [
      '-- leading comment',
      'CREATE TABLE public.orders (',
      '  id uuid',
      ');',
      '/* block ; comment */',
      'CREATE POLICY p ON public.orders',
      '  FOR SELECT',
      "  USING (note = 'semi;colon');",
      '-- trailing comment',
    ].join('\n');

    const { statements, warnings } = splitSqlStatements('001.sql', sql);
    expect(warnings).toEqual([]);
    expect(statements).toHaveLength(2);
    expect(statements[0].line).toBe(2);
    expect(statements[1].line).toBe(6);
    expect(statements[1].text).toContain("note = 'semi;colon'");
  });

  it('does not split inside dollar quotes or quoted identifiers', () => {
    const sql = [
      'CREATE FUNCTION demo() RETURNS trigger AS $$',
      'BEGIN',
      '  NEW.value := 1;',
      '  RETURN NEW;',
      'END;',
      '$$ LANGUAGE plpgsql;',
      'CREATE TABLE "Odd;Name" ("id" uuid);',
    ].join('\n');

    const { statements, warnings } = splitSqlStatements('002.sql', sql);
    expect(warnings).toEqual([]);
    expect(statements).toHaveLength(2);
    expect(statements[0].text).toContain('NEW.value := 1;');
    expect(statements[1].text).toContain('"Odd;Name"');
  });

  it('reports unterminated strings and block comments', () => {
    const quote = splitSqlStatements('bad.sql', "CREATE POLICY p ON t USING (name = 'oops);");
    expect(quote.warnings.join(' ')).toMatch(/unterminated/i);

    const comment = splitSqlStatements('bad.sql', 'CREATE TABLE t (id uuid); /* not closed');
    expect(comment.warnings.join(' ')).toMatch(/unterminated/i);
  });

  it('tokenizes quoted identifiers without treating them as keywords', () => {
    const tokens = tokenizeStatement('CREATE POLICY "select" ON "Orders" USING (true)', 1);
    expect(tokens[2]).toMatchObject({ kind: 'identifier', value: 'select' });
    expect(tokens.find((token) => token.value === 'Orders')?.kind).toBe('identifier');
  });
});

describe('migration inventory', () => {
  it('captures tables, columns, RLS and multiple policies', () => {
    const sql = [
      '-- customer orders',
      'CREATE TABLE public.orders (',
      '  id uuid PRIMARY KEY,',
      '  customer_id uuid NOT NULL,',
      '  total_cents integer DEFAULT 0,',
      '  created_at timestamptz,',
      '  CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES customers(id)',
      ');',
      'ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;',
      'CREATE POLICY "Customers read own orders" ON public.orders',
      '  FOR SELECT TO authenticated',
      '  USING (customer_id = auth.uid());',
      'CREATE POLICY orders_insert ON public.orders',
      '  AS RESTRICTIVE FOR INSERT TO authenticated, service_writer',
      '  WITH CHECK (customer_id = auth.uid());',
    ].join('\n');

    const inventory = parse(sql);
    expect(inventory.version).toBe(2);
    expect(inventory.stats.tables).toBe(1);
    expect(inventory.stats.policies).toBe(2);

    const orders = tableByName(inventory, 'orders');
    expect(orders.schema).toBe('public');
    expect(orders.definedInFiles).toBe(true);
    expect(orders.rls).toBe('enabled');
    expect(orders.columns).toEqual([
      { name: 'id', type: 'uuid', nullable: false, hasDefault: false, generated: false },
      { name: 'customer_id', type: 'uuid', nullable: false, hasDefault: false, generated: false },
      { name: 'total_cents', type: 'integer', nullable: true, hasDefault: true, generated: false },
      { name: 'created_at', type: 'timestamptz', nullable: true, hasDefault: false, generated: false },
    ]);
    expect(orders.primaryKey).toEqual(['id']);
    expect(orders.columnsComplete).toBe(true);
    expect(orders.foreignKeys).toEqual([
      {
        columns: ['customer_id'],
        referencedSchema: 'public',
        referencedTable: 'customers',
        referencedColumns: ['id'],
      },
    ]);
    expect(orders.locations[0]).toMatchObject({ file: '001_init.sql', line: 2, statement: 1 });

    const selectPolicy = orders.policies.find((policy) => policy.name === 'Customers read own orders');
    expect(selectPolicy).toMatchObject({
      command: 'SELECT',
      mode: 'PERMISSIVE',
      roles: ['authenticated'],
      using: 'customer_id = auth.uid()',
      withCheck: null,
    });
    expect(selectPolicy?.location).toMatchObject({ line: 10, statement: 3 });

    const insertPolicy = orders.policies.find((policy) => policy.name === 'orders_insert');
    expect(insertPolicy).toMatchObject({
      command: 'INSERT',
      mode: 'RESTRICTIVE',
      roles: ['authenticated', 'service_writer'],
      using: null,
      withCheck: 'customer_id = auth.uid()',
    });
  });

  it('records table-level keys, multi-word types and generated columns', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.events (',
        '  id uuid,',
        '  owner_id uuid NOT NULL,',
        '  payload jsonb DEFAULT \'{}\'::jsonb,',
        '  occurred_at timestamp with time zone NOT NULL,',
        '  PRIMARY KEY (id)',
        ');',
        'CREATE TABLE public.counters (',
        '  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,',
        '  label text',
        ');',
      ].join('\n'),
    );

    const events = tableByName(inventory, 'events');
    expect(events.primaryKey).toEqual(['id']);
    expect(events.columns).toEqual([
      { name: 'id', type: 'uuid', nullable: false, hasDefault: false, generated: false },
      { name: 'owner_id', type: 'uuid', nullable: false, hasDefault: false, generated: false },
      { name: 'payload', type: 'jsonb', nullable: true, hasDefault: true, generated: false },
      {
        name: 'occurred_at',
        type: 'timestamp with time zone',
        nullable: false,
        hasDefault: false,
        generated: false,
      },
    ]);
    expect(events.columnsComplete).toBe(true);

    const counters = tableByName(inventory, 'counters');
    expect(counters.primaryKey).toEqual(['id']);
    expect(counters.columns[0]).toEqual({
      name: 'id',
      type: 'integer',
      nullable: false,
      hasDefault: true,
      generated: true,
    });
  });

  it('applies ADD COLUMN, SET NOT NULL and ADD PRIMARY KEY without guessing', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.orders (id uuid, total integer);',
        'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS note text;',
        'ALTER TABLE public.orders ALTER COLUMN note SET NOT NULL;',
        'ALTER TABLE public.orders ADD CONSTRAINT orders_pkey PRIMARY KEY (id);',
      ].join('\n'),
    );

    const orders = tableByName(inventory, 'orders');
    expect(orders.primaryKey).toEqual(['id']);
    expect(orders.columns.find((column) => column.name === 'note')).toEqual({
      name: 'note',
      type: 'text',
      nullable: false,
      hasDefault: false,
      generated: false,
    });
    expect(orders.columnsComplete).toBe(true);
    expect(inventory.statements.every((statement) => statement.status === 'parsed')).toBe(true);
  });

  it('marks table mutations it cannot model as incomplete', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.orders (id uuid, note text);',
        'ALTER TABLE public.orders DROP COLUMN note;',
      ].join('\n'),
    );

    const orders = tableByName(inventory, 'orders');
    expect(orders.columnsComplete).toBe(false);
    expect(inventory.statements[1].status).toBe('unsupported');
  });

  it('parses RLS and column changes combined in one ALTER TABLE', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.orders (id uuid, note text);',
        'ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY, ALTER COLUMN note SET NOT NULL, ADD COLUMN IF NOT EXISTS tag text;',
      ].join('\n'),
    );

    const orders = tableByName(inventory, 'orders');
    expect(orders.rls).toBe('enabled');
    expect(orders.columns.find((column) => column.name === 'note')?.nullable).toBe(false);
    expect(orders.columns.find((column) => column.name === 'tag')).toMatchObject({
      name: 'tag',
      type: 'text',
      nullable: true,
    });
    expect(orders.columnsComplete).toBe(true);
    expect(inventory.statements[1].status).toBe('parsed');
  });

  it('fails closed when a combined ALTER TABLE contains an unsupported action', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.orders (id uuid, note text);',
        'ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY, DROP COLUMN note;',
      ].join('\n'),
    );

    const orders = tableByName(inventory, 'orders');
    expect(orders.rls).toBe('enabled');
    expect(orders.columnsComplete).toBe(false);
    expect(inventory.statements[1].status).toBe('unsupported');
  });

  it('preserves quoted identifiers, schema names and roles', () => {
    const inventory = parse(
      [
        'CREATE TABLE "Sales"."Order Items" (',
        '  "ID" bigint,',
        '  "Label" text',
        ');',
        'ALTER TABLE "Sales"."Order Items" ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY "read own" ON "Sales"."Order Items"',
        '  FOR SELECT TO "analyst role" USING (true);',
      ].join('\n'),
    );

    const table = tableByName(inventory, 'Sales.Order Items');
    expect(table.schema).toBe('Sales');
    expect(table.columns).toEqual([
      { name: 'ID', type: 'bigint', nullable: true, hasDefault: false, generated: false },
      { name: 'Label', type: 'text', nullable: true, hasDefault: false, generated: false },
    ]);
    expect(table.rls).toBe('enabled');
    expect(table.policies[0]).toMatchObject({
      name: 'read own',
      roles: ['analyst role'],
      using: 'true',
    });
  });

  it('handles comments and semicolons inside policy expressions', () => {
    const inventory = parse(
      [
        'CREATE TABLE t (id uuid);',
        'CREATE POLICY p ON t FOR SELECT TO authenticated',
        "  USING (note = 'semi;colon' AND other = $$dollar;$$);",
      ].join('\n'),
    );

    const table = tableByName(inventory, 't');
    expect(table.policies[0].using).toContain("'semi;colon'");
    expect(table.policies[0].using).toContain('$$dollar;$$');
  });

  it('applies ALTER, RENAME and DROP in file order and keeps history', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.t (id uuid);',
        'ALTER TABLE public.t ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY p1 ON public.t FOR SELECT TO authenticated USING (id IS NOT NULL);',
        'ALTER POLICY p1 ON public.t TO authenticated, editor USING (id > 0) WITH CHECK (id < 10);',
        'ALTER POLICY p1 ON public.t RENAME TO p2;',
        'CREATE POLICY p3 ON public.t FOR DELETE TO authenticated USING (id > 0);',
        'DROP POLICY p3 ON public.t;',
      ].join('\n'),
    );

    const table = tableByName(inventory, 't');
    expect(table.policies).toHaveLength(1);
    expect(table.policies[0]).toMatchObject({
      name: 'p2',
      roles: ['authenticated', 'editor'],
      using: 'id > 0',
      withCheck: 'id < 10',
    });
    expect(inventory.policyEvents.map((event) => event.action)).toEqual([
      'created',
      'altered',
      'renamed',
      'created',
      'dropped',
    ]);
    expect(inventory.statements.every((statement) => statement.status === 'parsed')).toBe(true);
  });

  it('distinguishes disabled RLS from missing RLS statements', () => {
    const inventory = parse(
      [
        'CREATE TABLE a (id uuid);',
        'CREATE TABLE b (id uuid);',
        'ALTER TABLE b DISABLE ROW LEVEL SECURITY;',
        'CREATE POLICY orphan_policy ON c FOR SELECT TO authenticated USING (true);',
      ].join('\n'),
    );

    expect(tableByName(inventory, 'a').rls).toBe('not-found');
    expect(tableByName(inventory, 'b').rls).toBe('disabled');
    const orphan = tableByName(inventory, 'c');
    expect(orphan.definedInFiles).toBe(false);
    expect(orphan.rls).toBe('not-found');
    expect(inventory.stats.incompleteTables).toBe(1);
  });

  it('uses the latest ENABLE/DISABLE statement as the final state', () => {
    const inventory = parse(
      [
        'CREATE TABLE t (id uuid);',
        'ALTER TABLE t ENABLE ROW LEVEL SECURITY;',
        'ALTER TABLE ONLY t DISABLE ROW LEVEL SECURITY;',
      ].join('\n'),
    );

    const table = tableByName(inventory, 't');
    expect(table.rls).toBe('disabled');
    expect(table.rlsLocations).toHaveLength(2);
  });

  it('flags incomplete policy changes and duplicate creates without inventing state', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.orders (id uuid);',
        'ALTER POLICY ghost ON public.orders USING (true);',
        'DROP POLICY missing ON public.orders;',
        'CREATE POLICY duplicate ON public.orders USING (true);',
        'CREATE POLICY duplicate ON public.orders USING (false);',
      ].join('\n'),
    );

    const table = tableByName(inventory, 'orders');
    expect(table.policies).toHaveLength(1);
    expect(table.policies[0].using).toBe('false');
    expect(
      inventory.statements.filter((statement) => statement.status !== 'parsed'),
    ).toHaveLength(3);
    expect(inventory.warnings.join(' ')).toMatch(/incomplete|already active/i);
  });

  it('reports unsupported and malformed statements without partial guesses', () => {
    const inventory = parse(
      [
        'CREATE INDEX orders_customer_idx ON orders (customer_id);',
        'GRANT SELECT ON orders TO authenticated;',
        'CREATE FUNCTION demo() RETURNS trigger AS $$ BEGIN RETURN NEW; END; $$ LANGUAGE plpgsql;',
        'CREATE TABLE broken (id uuid;',
        'CREATE POLICY no_table ON public.orders USING (true);',
      ].join('\n'),
    );

    const statuses = inventory.statements.map((statement) => statement.status);
    expect(statuses.filter((status) => status === 'unsupported')).toHaveLength(1);
    expect(inventory.statements[0]).toMatchObject({ kind: 'CREATE INDEX', status: 'parsed' });
    expect(inventory.statements[1]).toMatchObject({ kind: 'GRANT', status: 'parsed' });
    expect(statuses).toContain('warning');
    expect(inventory.tables.some((table) => table.name === 'broken')).toBe(false);
    expect(inventory.tables.some((table) => table.name === 'orders')).toBe(true);
  });

  it('preserves file and statement locations across multiple files', () => {
    const result = parseMigrationFiles([
      file('CREATE TABLE public.orders (id uuid);', '001_tables.sql'),
      file('ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;\nCREATE POLICY p ON public.orders USING (true);', '002_policies.sql'),
    ]);
    expect(result.errors).toEqual([]);
    const inventory = expectDefined(result.inventory, 'parsed inventory');
    const policy = tableByName(inventory, 'orders').policies[0];
    expect(policy.location).toMatchObject({ file: '002_policies.sql', line: 2, statement: 2 });
    expect(inventory.files).toEqual([
      { name: '001_tables.sql', size: expect.any(Number), statements: 1 },
      { name: '002_policies.sql', size: expect.any(Number), statements: 2 },
    ]);
  });

  it('truncates long expressions and marks them', () => {
    const longExpression = `(${'id > 0 AND '.repeat(400)}true)`;
    const inventory = parse(
      `CREATE TABLE t (id uuid);\nCREATE POLICY p ON t USING ${longExpression};`,
    );
    const policy = tableByName(inventory, 't').policies[0];
    expect(policy.expressionsTruncated).toBe(true);
    expect(policy.using?.length).toBeLessThanOrEqual(2002);
  });

  it('rejects files outside the documented limits', () => {
    const tooMany = Array.from({ length: SQL_IMPORT_LIMITS.maxFiles + 1 }, (_, index) =>
      file('CREATE TABLE t (id uuid);', `${index}.sql`),
    );
    expect(parseMigrationFiles(tooMany).errors.join(' ')).toMatch(/at most/i);
    expect(
      parseMigrationFiles([file('CREATE TABLE t (id uuid);', 'schema.txt')]).errors.join(' '),
    ).toMatch(/\.sql/i);
    expect(
      parseMigrationFiles([
        { name: 'huge.sql', size: SQL_IMPORT_LIMITS.maxFileBytes + 1, text: 'SELECT 1;' },
      ]).errors.join(' '),
    ).toMatch(/larger than/i);
    expect(parseMigrationFiles([file('CREATE TABLE t (id uuid);\u0000')]).errors.join(' ')).toMatch(
      /binary|NUL/i,
    );
    expect(parseMigrationFiles([file('-- only a comment')]).errors.join(' ')).toMatch(
      /no sql statements/i,
    );
    expect(
      parseMigrationFiles([
        file('CREATE TABLE a (id uuid);', '001_init.sql'),
        file('CREATE TABLE b (id uuid);', '001_init.sql'),
      ]).errors.join(' '),
    ).toMatch(/more than once/i);
  });

  it('suggests coverage without making a security claim', () => {
    const inventory = parse(
      [
        'CREATE TABLE t (id uuid, owner_id uuid);',
        'ALTER TABLE t ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY all_ops ON t FOR ALL TO authenticated USING (owner_id = auth.uid());',
      ].join('\n'),
    );
    const all = suggestChecks(tableByName(inventory, 't'));
    expect(all).toHaveLength(4);
    expect(all.every((suggestion) => suggestion.covered)).toBe(true);

    const second = parse(
      [
        'CREATE TABLE t (id uuid, owner_id uuid);',
        'CREATE POLICY select_only ON t FOR SELECT TO authenticated USING (owner_id = auth.uid());',
      ].join('\n'),
    );
    const selectOnly = suggestChecks(tableByName(second, 't'));
    expect(selectOnly.find((suggestion) => suggestion.operation === 'SELECT')?.covered).toBe(true);
    expect(selectOnly.find((suggestion) => suggestion.operation === 'UPDATE')?.covered).toBe(false);
    const update = expectDefined(
      selectOnly.find((suggestion) => suggestion.operation === 'UPDATE'),
      'UPDATE suggestion',
    );
    expect(update.caveat).toMatch(/select visibility/i);
    expect(update.caveat).toMatch(/with check/i);
    expect(JSON.stringify(selectOnly).toLowerCase()).not.toContain('vulnerable');
  });

  it('does not persist raw statement text in the inventory', () => {
    const inventory = parse(
      'CREATE TABLE t (id uuid);\nCREATE POLICY p ON t USING (secret = \'raw-statement-marker\');',
    );
    const serialized = JSON.stringify(inventory);
    expect(serialized).not.toContain('CREATE TABLE t');
    expect(serialized).not.toContain('CREATE POLICY p');
  });

  it('marks tables named inside a DDL DO block as needing review', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.tasks (id uuid primary key, owner_id uuid);',
        'CREATE TABLE public.notes (id uuid primary key);',
        'ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;',
        "DO $$ BEGIN EXECUTE 'create policy open on public.tasks using (true)'; END $$;",
        "DO $$ BEGIN PERFORM 1 FROM public.notes; END $$;",
      ].join('\n'),
    );
    expect(tableByName(inventory, 'tasks').columnsComplete).toBe(false);
    expect(tableByName(inventory, 'notes').columnsComplete).toBe(true);
    expect(inventory.warnings.join(' ')).toMatch(/DO block references tasks/);
    expect(inventory.statements[3]).toMatchObject({ kind: 'DO', status: 'unsupported' });
  });

  it('models DROP TABLE so a later CREATE TABLE is a fresh table', () => {
    const inventory = parse(
      [
        'CREATE TABLE public.t (id uuid, old_col text);',
        'CREATE POLICY p ON public.t USING (true);',
        'DROP TABLE IF EXISTS public.t, public.ghost CASCADE;',
        'CREATE TABLE public.t (id uuid primary key);',
      ].join('\n'),
    );
    const table = tableByName(inventory, 't');
    expect(table.columns.map((column) => column.name)).toEqual(['id']);
    expect(table.policies).toEqual([]);
    expect(table.columnsComplete).toBe(true);
    expect(inventory.policyEvents.map((event) => [event.action, event.policyName])).toEqual([
      ['created', 'p'],
      ['dropped', 'p'],
    ]);
    expect(inventory.warnings.join(' ')).not.toMatch(/duplicate/);
    expect(inventory.statements.every((statement) => statement.status === 'parsed')).toBe(true);
  });

  it('warns when DROP TABLE targets an unknown table without IF EXISTS', () => {
    const inventory = parse('CREATE TABLE a (id uuid);\nDROP TABLE missing;');
    expect(inventory.statements[1].status).toBe('warning');
    expect(tableByName(inventory, 'a').columns).toHaveLength(1);
  });

  it('applies RLS toggles alongside other ALTER TABLE actions', () => {
    const inventory = parse(
      [
        'CREATE TABLE t (id uuid);',
        'ALTER TABLE t ADD COLUMN x int, ENABLE ROW LEVEL SECURITY;',
      ].join('\n'),
    );
    const table = tableByName(inventory, 't');
    expect(table.columns.map((column) => column.name)).toEqual(['id', 'x']);
    expect(table.rls).toBe('enabled');
    expect(table.columnsComplete).toBe(true);
    expect(inventory.statements[1].status).toBe('parsed');
  });

  it('resolves unqualified names to the first search_path schema, per file', () => {
    const app = [
      'SET search_path TO "$user", app, public;',
      'CREATE TABLE todos (id uuid PRIMARY KEY);',
      'ALTER TABLE todos ENABLE ROW LEVEL SECURITY;',
      'CREATE POLICY own ON todos FOR SELECT USING (true);',
      "SELECT pg_catalog.set_config('search_path', 'pg_catalog, \"Billing\", public', false);",
      'CREATE TABLE invoices (id uuid PRIMARY KEY);',
      'SET LOCAL search_path = pg_temp, \'Mixed\';',
      'CREATE TABLE notes (id uuid PRIMARY KEY);',
      'RESET search_path;',
      'CREATE TABLE plain (id uuid PRIMARY KEY);',
      'SET search_path TO app;',
      'DROP TABLE plain;',
    ].join('\n');
    const result = parseMigrationFiles([file(app), file('CREATE TABLE later (id uuid);', '002_next.sql')]);
    const inventory = expectDefined(result.inventory, 'parsed inventory');
    expect(inventory.tables.map((item) => item.displayName).sort()).toEqual(
      ['Billing.invoices', 'Mixed.notes', 'app.todos', 'later', 'plain'].sort(),
    );
    const todos = tableByName(inventory, 'app.todos');
    expect(todos.rls).toBe('enabled');
    expect(todos.policies.map((policy) => policy.name)).toEqual(['own']);
    // DROP TABLE plain under search_path app targets app.plain, which does not exist.
    expect(inventory.warnings.some((warning) => warning.includes('DROP TABLE app.plain'))).toBe(true);
    expect(inventory.statements.filter((item) => item.kind === 'SET')[0]?.status).toBe('parsed');
  });

  it('warns and keeps the current schema when search_path is not a literal', () => {
    const inventory = parse(
      [
        'SET search_path TO app;',
        "SELECT set_config('search_path', current_setting('app.path'), false);",
        'CREATE TABLE todos (id uuid PRIMARY KEY);',
      ].join('\n'),
    );
    expect(inventory.tables.map((item) => item.displayName)).toEqual(['app.todos']);
    expect(inventory.warnings.some((warning) => warning.includes('non-literal'))).toBe(true);
  });

  it('parses FORCE / NO FORCE RLS and treats OWNER TO as a no-op (pg_dump output)', () => {
    const inventory = parse(
      [
        'CREATE TABLE "public"."t" ("id" uuid NOT NULL);',
        'ALTER TABLE "public"."t" OWNER TO "postgres";',
        'ALTER TABLE "public"."t" ENABLE ROW LEVEL SECURITY;',
        'ALTER TABLE ONLY "public"."t" FORCE ROW LEVEL SECURITY;',
      ].join('\n'),
    );
    const table = tableByName(inventory, 't');
    expect(table.forced).toBe(true);
    expect(table.rls).toBe('enabled');
    expect(table.columnsComplete).toBe(true);
    expect(inventory.statements.every((statement) => statement.status === 'parsed')).toBe(true);

    const unforced = parse('CREATE TABLE t (id uuid);\nALTER TABLE t FORCE ROW LEVEL SECURITY, NO FORCE ROW LEVEL SECURITY;');
    expect(tableByName(unforced, 't').forced).toBe(false);
  });
});


describe('migration inventory: dump-style files', () => {
  it('skips psql meta-commands without swallowing the next statement', () => {
    const inventory = parse('\\set ON_ERROR_STOP on\ncreate table public.a (id uuid primary key);');
    expect(inventory.tables.map((table) => table.name)).toEqual(['a']);
    expect(inventory.warnings.join(' ')).toContain('psql meta-command \\set ON_ERROR_STOP on was skipped');
  });

  it('labels CREATE OR REPLACE statements by what they create', () => {
    const inventory = parse(
      'create or replace function public.f() returns int language sql as $$ select 1 $$;',
    );
    expect(inventory.statements[0]).toMatchObject({ kind: 'CREATE OR REPLACE FUNCTION', status: 'unsupported' });
  });

  it('counts grants and comments as parsed, not as needing review', () => {
    const inventory = parse(
      [
        'create table public.a (id uuid primary key);',
        'grant all on table public.a to anon, authenticated, service_role;',
        "comment on table public.a is 'A table';",
        'alter default privileges in schema public grant all on tables to anon;',
      ].join('\n'),
    );
    expect(inventory.stats.needsReview).toBe(0);
  });
});
