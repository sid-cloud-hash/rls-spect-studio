/**
 * Builds a string-keyed lookup table with no prototype. Keys such as "constructor", "toString" or
 * "__proto__" then read as missing instead of resolving to Object.prototype members, which matters
 * because ids come from saved browser state and imported files.
 */
export function lookupTable<T>(entries: Iterable<readonly [string, T]>): Partial<Record<string, T>> {
  const table = Object.create(null) as Record<string, T>;
  for (const [key, value] of entries) table[key] = value;
  return table;
}
