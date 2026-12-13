import { expect } from 'vitest';

/**
 * Asserts that a value a test depends on exists, and narrows its type. Tests use this in place of
 * non-null assertions, so a missing value fails with a clear message instead of a TypeError later.
 */
export function expectDefined<T>(value: T | null | undefined, what = 'value'): T {
  expect(value, `${what} should exist`).not.toBeNull();
  expect(value, `${what} should exist`).toBeDefined();
  if (value === null || value === undefined) throw new Error(`${what} should exist`);
  return value;
}
