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
    expect(E2E_CASES.length).toBe(10);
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
});
