/**
 * A count and its noun, agreeing: "1 page", "3 pages", "1,204 pages". One
 * helper for every zone, so no sentence an attorney reads says "1 documents"
 * (`plural.test.ts` also sweeps the source for the hand-written form).
 */
export function countOf(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${digits(count)} ${count === 1 ? singular : pluralForm}`;
}

/** A number as the attorney reads it, with thousands separators: "1,204". */
export function digits(count: number): string {
  return count.toLocaleString('en-US');
}
