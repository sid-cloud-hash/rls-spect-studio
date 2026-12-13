import { describe, expect, it } from 'vitest';
import { IDENTITY_BY_ID, IDENTITY_KINDS } from '../data/fixtures';
import { lookupTable } from './lookup';
import { IDENTITY_UUIDS } from './pgtap';

const PROTOTYPE_KEYS = ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'];

describe('lookupTable', () => {
  it('returns stored values and treats prototype member names as missing', () => {
    const table = lookupTable([
      ['a', 1],
      ['b', 2],
    ]);
    expect(table.a).toBe(1);
    expect(table.b).toBe(2);
    for (const key of PROTOTYPE_KEYS) expect(table[key]).toBeUndefined();
  });

  it('keeps identity lookups safe for ids read from saved state', () => {
    for (const key of PROTOTYPE_KEYS) {
      expect(IDENTITY_BY_ID[key]).toBeUndefined();
      expect(IDENTITY_KINDS[key]).toBeUndefined();
      expect(IDENTITY_UUIDS[key]).toBeUndefined();
    }
    expect(IDENTITY_BY_ID['user-a']?.label).toBeTruthy();
    expect(IDENTITY_UUIDS['user-a']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
