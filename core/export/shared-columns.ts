/**
 * Columns the page shows more than once. A gap of a couple of ems between
 * two runs is a column boundary (line-cells.ts); a narrower one is a word
 * space. But a label and its value set with one tab stop sit as far apart as
 * the label is short: "RESPONDING PARTY:" and "SET NO.:" leave a wide gap
 * before their values and "PROPOUNDING PARTY:" a narrow one — and that one
 * row came out joined with a space, its value two ems left of the column the
 * rows under it kept. A run that starts where at least two other lines start
 * a column, a full em past the text before it, starts that column too.
 */

import type { LayoutTextRun } from '@shared/types';

/** A gap this wide (× size) reads as a column boundary on its own (COLUMN_GAP in line-cells.ts). */
const COLUMN_GAP = 2.2;
/** A narrower gap still opens a column where other lines have one: at least this wide (× size). */
const SHARED_GAP = 1;
/** Column starts this close, points, are one column. */
const SAME_COLUMN = 1.5;
/** A column counts as shared when this many other lines start it. */
const MIN_LINES = 2;

/** Where each line starts a column after a plain column gap: one x per such run. */
export function columnStartsOf(lines: readonly (readonly LayoutTextRun[])[]): number[] {
  const starts: number[] = [];
  for (const runs of lines) {
    const ordered = [...runs].sort((a, b) => a.x - b.x);
    let right = Number.NEGATIVE_INFINITY;
    for (const run of ordered) {
      if (run.x - right > COLUMN_GAP * Math.max(run.sizePt, 1) && Number.isFinite(right)) {
        starts.push(run.x);
      }
      right = Math.max(right, run.x + run.width);
    }
  }
  return starts;
}

/** Whether `run`, a gap of `gap` points past the text before it, starts a column other lines start. */
export function startsSharedColumn(
  run: LayoutTextRun,
  gap: number,
  starts: readonly number[]
): boolean {
  if (gap <= SHARED_GAP * Math.max(run.sizePt, 1)) return false;
  return starts.filter((x) => Math.abs(x - run.x) <= SAME_COLUMN).length >= MIN_LINES;
}
