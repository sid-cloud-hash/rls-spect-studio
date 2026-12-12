import { describe, expect, it } from 'vitest';
import { IDENTITY_UUIDS, OTHER_USER_UUID } from '../pgtap';
import { buildE2eHarness, E2E_CASES } from './harness';

const fixture = {
  name: '20261117090000_tasks_e2e.sql',
  text: [
    'create table public.tasks (',
    '  id uuid primary key,',
    '  owner_id uuid not null references auth.users (id) on delete cascade,',
    '  title text not null,',
    '  done boolean not null default false,',
    '  created_at timestamptz not null default now()',
    ');',
    'alter table public.tasks enable row level security;',
    'create policy tasks_select_own on public.tasks for select to authenticated',
    '  using (owner_id = auth.uid());',
    'create policy tasks_insert_own on public.tasks for insert to authenticated',
    '  with check (owner_id = auth.uid());',
    'create policy tasks_update_own on public.tasks for update to authenticated',
    '  using (owner_id = auth.uid()) with check (owner_id = auth.uid());',
    'create policy tasks_delete_own on public.tasks for delete to authenticated',
    '  using (owner_id = auth.uid());',
    'grant select, insert, update, delete on table public.tasks to authenticated;',
    'create table public.events (',
    '  id uuid primary key,',
    '  owner_id uuid not null references auth.users (id) on delete cascade,',
    '  happened_at timestamptz not null',
    ') partition by hash (id);',
    'create table public.events_p0 partition of public.events',
    '  for values with (modulus 1, remainder 0);',
    'alter table public.events enable row level security;',
    'create policy events_select_own on public.events for select to authenticated',
    '  using (owner_id = auth.uid());',
    'create policy events_insert_own on public.events for insert to authenticated',
    '  with check (owner_id = auth.uid());',
    'grant select, insert on table public.events to authenticated;',
    'grant select, insert on table public.tasks to anon;',
  ].join('\n'),
};

describe('pgTAP E2E harness', () => {
  it('generates every ownership case with no exclusions', () => {
    const { pack } = buildE2eHarness(fixture);
    expect(pack.status).toBe('generated');
    expect(pack.excluded).toEqual([]);
    expect(pack.assertions).toBe(E2E_CASES.length);
    expect(pack.generated.map((item) => item.scenarioId)).toEqual(
      E2E_CASES.map((item) => `e2e-case-${item.key.toLowerCase()}`),
    );
    expect(pack.generated.map((item) => item.operation)).toEqual(
      E2E_CASES.map((item) => item.operation),
    );
    expect(pack.generated.map((item) => item.expected)).toEqual(
      E2E_CASES.map((item) => item.expected),
    );
  });

  it('keeps cross-user fixtures on the other configured identity', () => {
    const { pack } = buildE2eHarness(fixture);
    const sql = pack.sqlFile?.contents ?? '';
    const fixtureRows = sql
      .split('\n')
      .filter((line) => line.startsWith('insert into "public"."tasks"'));
    expect(fixtureRows).toHaveLength(1);
    expect(fixtureRows[0]).toContain(`'${IDENTITY_UUIDS['user-a']}'`);
    expect(sql).not.toContain(OTHER_USER_UUID);
    expect(sql).toContain(`select plan(${E2E_CASES.length});`);
    expect(E2E_CASES.length).toBe(11);
  });

  it('proves the denied INSERT by the RLS message and covers the ownership hijack', () => {
    const sql = buildE2eHarness(fixture).pack.sqlFile?.contents ?? '';
    expect(sql.match(/'new row violates row-level security policy for table "tasks"'/g)).toHaveLength(3);
    expect(sql).not.toMatch(/'42501',\n\s*null/);
    expect(sql).toContain(`set "owner_id" = '${IDENTITY_UUIDS['user-b']}' where "id"`);
    expect(sql.match(/Scenario e2e-case-e:/g)).toHaveLength(1);
  });

  it('runs anon denies as role anon and the permitted DELETE last, rolled back', () => {
    const sql = buildE2eHarness(fixture).pack.sqlFile?.contents ?? '';
    expect(sql).toContain('-- Anon visitor (anon)\nreset role;\nreset request.jwt.claim.sub;\nset local role anon;\n');
    expect(sql.match(/set local role anon;/g)).toHaveLength(1);
    expect(sql).toContain("Scenario e2e-case-h: an anonymous (anon, no JWT subject) denied SELECT");
    expect(sql).toContain("Scenario e2e-case-i: an anonymous (anon, no JWT subject) denied INSERT");
    expect(sql.indexOf('Scenario e2e-case-j:')).toBeGreaterThan(sql.indexOf('Scenario e2e-case-i:'));
    expect(sql).toContain("exception when sqlstate 'P0001' then");
  });

  it('rolls back wrongly successful denied writes and checks the fixture row exists first', () => {
    const sql = buildE2eHarness(fixture).pack.sqlFile?.contents ?? '';
    const row = /^insert into "public"\."tasks" \("id"[^)]*\) values \('([0-9a-f-]+)'/m.exec(sql)?.[1];
    expect(sql.indexOf(`if not exists (select 1 from "public"."tasks" where "id" = '${row}') then`)).toBeLessThan(
      sql.indexOf('set local role'),
    );
    expect(sql).not.toMatch(/is_empty\(\n {2}\$pgtap\$(?:update|delete)/);
    expect(sql).toContain("raise exception 'denied UPDATE affected % rows, expected 0', affected;");
    expect(sql).toContain("raise exception 'denied DELETE affected % rows, expected 0', affected;");
  });

  it('targets the inserted row when the owner column is the primary key (profiles shape)', () => {
    const profiles = {
      name: 'profiles.sql',
      text: [
        'create table public.tasks (',
        '  id uuid primary key references auth.users (id) on delete cascade,',
        '  display_name text not null',
        ');',
        'alter table public.tasks enable row level security;',
        'create policy p_sel on public.tasks for select to authenticated using (id = auth.uid());',
        'create policy p_ins on public.tasks for insert to authenticated with check (id = auth.uid());',
        'create policy p_upd on public.tasks for update to authenticated using (id = auth.uid());',
        'create policy p_del on public.tasks for delete to authenticated using (id = auth.uid());',
      ].join('\n'),
    };
    const { pack } = buildE2eHarness(profiles);
    const ownerA = IDENTITY_UUIDS['user-a'];
    // U-A already owns the only row it may have, so case C cannot insert a second one.
    // Case K targets public.events, which this tasks-only fixture does not import.
    expect(pack.excluded.map((item) => item.scenarioId).sort()).toEqual(['e2e-case-c', 'e2e-case-k']);
    const sql = pack.sqlFile?.contents ?? '';
    expect(sql).toContain(`insert into "public"."tasks" ("id", "display_name") values ('${ownerA}', 'fixture');`);
    const targets = Array.from(sql.matchAll(/where "id" = '([0-9a-f-]+)'/g), (m) => m[1]);
    expect(targets.length).toBeGreaterThanOrEqual(7);
    expect(new Set(targets)).toEqual(new Set([ownerA]));
  });
});
