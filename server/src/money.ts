/**
 * All monetary values are persisted as integer cents so that arithmetic never
 * accumulates floating point drift. The public API still speaks in decimals so
 * the React console can render numbers without conversion.
 */

export function toCents(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100);
}

export function fromCents(cents: number | null | undefined): number {
  if (cents === null || cents === undefined) return 0;
  return Math.round(Number(cents)) / 100;
}

export function round2(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}
