// Shared helpers for holdout unit scripts.

export interface UnitResult {
  pass: boolean;
  detail: string;
}

export function ok(detail: string): UnitResult {
  return { pass: true, detail };
}

export function fail(detail: string): UnitResult {
  return { pass: false, detail };
}

/** Deep equality ignoring object key order. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a && b && typeof a === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}
