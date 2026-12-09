import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
