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
