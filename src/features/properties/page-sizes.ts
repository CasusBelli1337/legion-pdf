/**
 * Page sizes in the words an attorney uses: inches, and the paper's name when
 * it has one. A production mixing Letter and Legal pages says so, because a
 * court filing that should be all Letter is exactly what this is checked for.
 */

import { countOf } from '@shared/plural';
import type { PageSize } from '@shared/types';

const POINTS_PER_INCH = 72;
/** A PDF written by Word or a scanner is often a point or two off the nominal size. */
const TOLERANCE = 3;

const NAMED: ReadonlyArray<{ name: string; width: number; height: number }> = [
  { name: 'Letter', width: 612, height: 792 },
  { name: 'Legal', width: 612, height: 1008 },
  { name: 'A4', width: 595.28, height: 841.89 },
  { name: 'Tabloid', width: 792, height: 1224 },
];

function inches(points: number): string {
  return String(Math.round((points / POINTS_PER_INCH) * 100) / 100);
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= TOLERANCE;
}

/** "8.5 × 11 in (Letter)", or "11 × 8.5 in (Letter, sideways)". */
export function pageSizeLabel(size: PageSize): string {
  const base = `${inches(size.width)} × ${inches(size.height)} in`;
  for (const paper of NAMED) {
    if (near(size.width, paper.width) && near(size.height, paper.height)) {
      return `${base} (${paper.name})`;
    }
    if (near(size.width, paper.height) && near(size.height, paper.width)) {
      return `${base} (${paper.name}, sideways)`;
    }
  }
  return base;
}

function countBy(sizes: readonly PageSize[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const size of sizes) {
    const label = pageSizeLabel(size);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

export function describePageSizes(sizes: readonly PageSize[]): { value: string; quiet?: boolean } {
  if (sizes.length === 0) return { value: 'Reading the pages', quiet: true };
  const counts = [...countBy(sizes)].sort((a, b) => b[1] - a[1]);
  const [first] = counts;
  if (first !== undefined && counts.length === 1) return { value: first[0] };
  const parts = counts.map(([label, count]) => `${countOf(count, 'page')} ${label}`);
  return { value: `Mixed: ${parts.join('; ')}` };
}
