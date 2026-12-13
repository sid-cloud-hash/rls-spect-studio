import { describe, expect, it } from 'vitest';
import { parseMigrationFiles } from './sqlImport';
import { countBySeverity, findStaticRisks, isAlwaysTrue, readsUserMetadata } from './staticFindings';
import type { ImportedInventory } from './types';

function inventoryOf(sql: string): ImportedInventory {
  const { inventory, errors } = parseMigrationFiles([{ name: '001.sql', size: sql.length, text: sql }]);
  if (!inventory) throw new Error(errors.join('; '));
  return inventory;
}

const OWNED = `create table public.notes (
  id uuid primary key,
  owner_id uuid not null references auth.users (id),
  body text
);
alter table public.notes enable row level security;
`;

describe('static RLS findings', () => {
  it('flags a public table without RLS as high, with enable SQL', () => {
    const [finding, ...rest] = findStaticRisks(inventoryOf('create table public.invoices (id uuid primary key);'));
    expect(rest).toHaveLength(0);
    expect(finding).toMatchObject({ rule: 'rls-off', severity: 'high', table: 'invoices', id: 'F-01' });
    expect(finding?.suggestionSql).toBe('ALTER TABLE "public"."invoices" ENABLE ROW LEVEL SECURITY;');
  });

  it('treats RLS off outside the public schema as medium', () => {
    const [finding] = findStaticRisks(inventoryOf('create table private.keys (id uuid primary key);'));
    expect(finding).toMatchObject({ rule: 'rls-off', severity: 'medium' });
  });

  it('does not flag tables that are only referenced, not defined', () => {
    const findings = findStaticRisks(
      inventoryOf('create policy p on public.elsewhere for select to authenticated using (true);'),
    );
    expect(findings.map((finding) => finding.rule)).not.toContain('rls-off');
  });

  it('flags UPDATE USING (true) as an open write', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy edit on public.notes for update to authenticated using ( TRUE );`),
    );
    expect(findings).toEqual([expect.objectContaining({ rule: 'open-write', severity: 'high', policy: 'edit' })]);
  });

  it('flags INSERT WITH CHECK (true) as high when the table has an owner column', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy add on public.notes for insert to authenticated with check (true);`),
    );
    expect(finding).toMatchObject({ rule: 'open-insert', severity: 'high' });
    expect(finding?.risk).toContain('owner_id');
  });

  it('flags INSERT WITH CHECK (true) as medium on a table without an owner column', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`create table public.feedback (id bigint primary key, message text);
alter table public.feedback enable row level security;
create policy send on public.feedback for insert to anon with check (true);`),
    );
    expect(finding).toMatchObject({ rule: 'open-insert', severity: 'medium' });
  });

  it('flags policies that read user_metadata, once per policy', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy admins on public.notes for all to authenticated
  using ((auth.jwt() -> 'user_metadata' ->> 'role') = 'admin');`),
    );
    expect(findings).toEqual([expect.objectContaining({ rule: 'user-metadata', severity: 'high' })]);
  });

  it('flags anonymous SELECT USING (true) as low and ignores it for authenticated only', () => {
    expect(
      findStaticRisks(inventoryOf(`${OWNED}create policy pub on public.notes for select using (true);`)),
    ).toEqual([expect.objectContaining({ rule: 'open-read', severity: 'low' })]);
    expect(
      findStaticRisks(inventoryOf(`${OWNED}create policy pub on public.notes for select to authenticated using (true);`)),
    ).toEqual([]);
  });

  it('flags RLS with no policies as low', () => {
    expect(findStaticRisks(inventoryOf(OWNED))).toEqual([
      expect.objectContaining({ rule: 'no-policies', severity: 'low' }),
    ]);
  });

  it('flags a scoped write policy without TO, with quoted ALTER POLICY SQL', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy "Owner's delete" on public.notes for delete using (owner_id = auth.uid());`),
    );
    expect(finding).toMatchObject({ rule: 'public-role-write', severity: 'low' });
    expect(finding?.suggestionSql).toBe(`ALTER POLICY "Owner's delete" ON "public"."notes" TO authenticated;`);
  });

  it('does not flag owner-scoped policies or restrictive always-true policies', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy own on public.notes for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy r on public.notes as restrictive for update to authenticated using (true);`),
    );
    expect(findings).toEqual([]);
  });

  it('orders by severity, then table, and counts by severity', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create table public.a (id int primary key);
create policy pub on public.notes for select using (true);`),
    );
    expect(findings.map((finding) => [finding.id, finding.severity, finding.table])).toEqual([
      ['F-01', 'high', 'a'],
      ['F-02', 'low', 'notes'],
    ]);
    expect(countBySeverity(findings)).toEqual({ high: 1, medium: 0, low: 1 });
  });

  it('detects always-true expressions and user metadata without regexes', () => {
    expect(isAlwaysTrue('((true))')).toBe(true);
    expect(isAlwaysTrue(' true ')).toBe(true);
    expect(isAlwaysTrue('true or false')).toBe(false);
    expect(isAlwaysTrue('(true) and (owner = auth.uid())')).toBe(false);
    expect(isAlwaysTrue(null)).toBe(false);
    expect(readsUserMetadata("auth.jwt()->'raw_user_meta_data'")).toBe(true);
    expect(readsUserMetadata("auth.jwt()->'app_metadata'")).toBe(false);
  });
});

describe('static RLS findings: accuracy fixes', () => {
  it('treats a bare REFERENCES auth.users as an owner column', () => {
    const inventory = inventoryOf(`create table public.profiles (
  id uuid not null references auth.users on delete cascade,
  primary key (id)
);
alter table public.profiles enable row level security;
create policy p on public.profiles for insert to authenticated with check (true);`);
    expect(inventory.tables[0]?.foreignKeys[0]).toMatchObject({
      columns: ['id'],
      referencedSchema: 'auth',
      referencedTable: 'users',
      referencedColumns: ['id'],
    });
    const [finding] = findStaticRisks(inventory);
    expect(finding).toMatchObject({ rule: 'open-insert', severity: 'high' });
    expect(finding?.risk).toContain('through id');
  });

  it('ignores open policies that only apply to service_role', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy "Service role full access" on public.notes
  for all to service_role using (true) with check (true);`),
    );
    expect(findings.map((finding) => finding.rule)).toEqual([]);
  });

  it('reports RLS disabled in a later migration even when the table is defined elsewhere', () => {
    const [finding] = findStaticRisks(inventoryOf('alter table public.profiles disable row level security;'));
    expect(finding).toMatchObject({ rule: 'rls-off', severity: 'medium' });
    expect(finding?.title).toBe('Row level security is disabled on profiles');
    expect(finding?.risk).toContain('defined outside these files');
  });

  it('notes that policies have no effect while RLS is off', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`create table public.notes (id uuid primary key, owner_id uuid references auth.users (id));
create policy own on public.notes for select to authenticated using (owner_id = (select auth.uid()));`),
    );
    expect(finding).toMatchObject({ rule: 'rls-off', severity: 'high' });
    expect(finding?.risk).toContain('Its policy has no effect until RLS is on.');
  });

  it('does not flag an open permissive policy that a restrictive owner check narrows', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy own on public.notes as restrictive for all to authenticated
  using (owner_id = (select auth.uid()));
create policy open on public.notes for update to authenticated using (true);`),
    );
    expect(findings.map((finding) => finding.rule)).toEqual([]);
  });

  it('flags a table with only restrictive policies as denying everything', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy own on public.notes as restrictive for select to authenticated
  using (owner_id = (select auth.uid()));`),
    );
    expect(finding).toMatchObject({ rule: 'no-policies', title: 'notes has only restrictive policies' });
  });

  it('describes an owner-checked UPDATE with an open WITH CHECK as medium', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy edit on public.notes for update to authenticated
  using (owner_id = (select auth.uid())) with check (true);`),
    );
    expect(finding).toMatchObject({ rule: 'open-write', severity: 'medium' });
    expect(finding?.title).toBe('UPDATE policy "edit" does not check the new row');
    expect(finding?.risk).toContain('changing its owner column');
  });

  it('treats auth.uid() IS NOT NULL on writes as open to every signed-in user', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy edit on public.notes for delete to authenticated
  using ((select auth.uid()) is not null);`),
    );
    expect(finding).toMatchObject({ rule: 'open-write', severity: 'high' });
    expect(finding?.title).toBe('DELETE policy "edit" only checks that someone is signed in');
    expect(finding?.risk).toContain('any signed-in user can delete');
  });

  it("treats auth.role() = 'authenticated' on insert as open", () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy add on public.notes for insert to authenticated
  with check (auth.role() = 'authenticated');`),
    );
    expect(finding).toMatchObject({ rule: 'open-insert', severity: 'high' });
    expect(finding?.risk).toContain('only asks whether someone is signed in');
  });

  it('does not flag a signed-in-only SELECT policy', () => {
    const findings = findStaticRisks(
      inventoryOf(`${OWNED}create policy read on public.notes for select to authenticated
  using (auth.uid() is not null);`),
    );
    expect(findings).toEqual([]);
  });

  it('raises open uploads to storage.objects to high', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`create policy upload on storage.objects for insert to authenticated with check (true);`),
    );
    expect(finding).toMatchObject({ rule: 'open-insert', severity: 'high' });
    expect(finding?.risk).toContain('any bucket');
  });

  it('flags a public view without security_invoker over an RLS table as high', () => {
    const [finding] = findStaticRisks(
      inventoryOf(`${OWNED}create policy own on public.notes for select to authenticated
  using (owner_id = (select auth.uid()));
create or replace view public.note_feed as select n.id, n.body from public.notes n;`),
    );
    expect(finding).toMatchObject({ rule: 'view-bypass', severity: 'high', table: 'note_feed' });
    expect(finding?.risk).toContain('It reads public.notes, which has RLS on');
    expect(finding?.suggestionSql).toBe('ALTER VIEW "public"."note_feed" SET (security_invoker = true);');
  });

  it('accepts views with security_invoker, set at creation or later', () => {
    const created = findStaticRisks(
      inventoryOf(`${OWNED}create policy own on public.notes for select to authenticated using (owner_id = (select auth.uid()));
create view public.a with (security_invoker = true) as select * from public.notes;
create view public.b as select * from public.notes;
alter view public.b set (security_invoker = on);`),
    );
    expect(created.map((finding) => finding.rule)).toEqual([]);
  });

  it('flags materialized views and forgets dropped views', () => {
    const findings = findStaticRisks(
      inventoryOf(`create materialized view public.stats as select count(*) from public.events;
create view public.gone as select 1;
drop view if exists public.gone;`),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: 'view-bypass', severity: 'medium', table: 'stats' });
    expect(findings[0]?.suggestionSql).toBe('REVOKE SELECT ON "public"."stats" FROM anon, authenticated;');
  });

  it('ignores views outside the public schema', () => {
    expect(findStaticRisks(inventoryOf('create view private.v as select 1;'))).toEqual([]);
  });

  it('recognises more always-true spellings', () => {
    expect(isAlwaysTrue('1 = 1')).toBe(true);
    expect(isAlwaysTrue("('true'::boolean)")).toBe(true);
    expect(isAlwaysTrue('owner_id = auth.uid()')).toBe(false);
  });
});
