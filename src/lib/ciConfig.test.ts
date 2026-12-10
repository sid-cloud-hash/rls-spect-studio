import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkRlsMutation } from '../../scripts/check-rls-mutation.mjs';
import { SUPABASE_CLI_VERSION } from './pgtap';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('pinned Supabase CLI version', () => {
  it('matches the pgTAP workflow and the local verification script', () => {
    expect(read('.github/workflows/pgtap-e2e.yml').match(/SUPABASE_CLI_VERSION: (\S+)/)?.[1]).toBe(
      SUPABASE_CLI_VERSION,
    );
    expect(read('scripts/verify-local-supabase.sh').match(/SUPABASE_CLI_VERSION:-([^}]+)\}/)?.[1]).toBe(
      SUPABASE_CLI_VERSION,
    );
  });
});

describe('RLS-disabled mutation check', () => {
  const tap = (...lines: string[]) => ['/tmp/supabase/tests/x.sql ..', ...lines, 'Failed 2/3 subtests'].join('\n');

  it('passes when every deny assertion fails and the plan is complete', () => {
    const result = checkRlsMutation(
      tap('1..3', 'ok 1 - owner may select own row', 'not ok 2 - cross-user denied SELECT', 'not ok 3 - anon deny INSERT\r'),
    );
    expect(result.errors).toEqual([]);
    expect(result.summary).toEqual({ deny: { ok: 0, notOk: 2 }, allow: { ok: 1, notOk: 0 } });
  });

  it('fails when a deny assertion still passes', () => {
    const result = checkRlsMutation(tap('1..2', 'not ok 1 - cross-user denied SELECT', 'ok 2 - anon denied INSERT'));
    expect(result.errors).toEqual([expect.stringContaining('deny assertion 2 still passes')]);
  });

  it('fails when there are no deny assertions', () => {
    const result = checkRlsMutation(tap('1..1', 'not ok 1 - owner may select own row (Denver office)'));
    expect(result.errors).toEqual([expect.stringContaining('no deny assertions')]);
  });

  it('fails on truncated output or a missing plan', () => {
    expect(checkRlsMutation(tap('1..3', 'not ok 1 - cross-user denied SELECT')).errors).toEqual([
      expect.stringContaining('parsed 1 assertions but the plan declares 3'),
    ]);
    expect(checkRlsMutation('/tmp/supabase/tests/x.sql .. Dubious').errors).toContainEqual(
      expect.stringContaining('no TAP plan line'),
    );
  });

  it('runs in the pgTAP workflow after RLS is disabled and before the stack stops', () => {
    const workflow = read('.github/workflows/pgtap-e2e.yml');
    const order = [
      'name: Run generated pgTAP tests',
      'disable row level security',
      'supabase test db --debug > pgtap-output/pgtap-rls-disabled.txt',
      'node scripts/check-rls-mutation.mjs pgtap-output/pgtap-rls-disabled.txt',
      'name: Stop local stack',
    ].map((needle) => workflow.indexOf(needle));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
