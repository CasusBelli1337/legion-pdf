/**
 * The shape of a paragraph `paragraphs.ts` found: how its lines sit against
 * their edges, the column it stands in, and its leading — the facts an edit has
 * to keep so a rewritten paragraph sits where the old one did.
 */

import type { TextAlignment } from '@shared/types';
import { EDGE_TOLERANCE, overlap } from './paragraphs';
import type { TextLine } from './text-lines';

function aligned(values: readonly number[]): boolean {
  return values.length > 0 && Math.max(...values) - Math.min(...values) <= EDGE_TOLERANCE;
}

/** How a paragraph's lines sit against its edges. Left when there is no way to tell. */
export function alignmentOf(lines: readonly TextLine[]): TextAlignment {
  if (lines.length < 2) return 'left';
  const body = lines.slice(1);
  const lefts = body.map((line) => line.start);
  const rights = lines.slice(0, -1).map((line) => line.end);
  const centers = lines.map((line) => (line.start + line.end) / 2);
  if (aligned(lefts) && aligned(rights) && lines.length > 2) return 'justify';
  if (aligned([lines[0]?.start ?? 0, ...lefts])) return 'left';
  if (aligned(lines.map((line) => line.end))) return 'right';
  if (aligned(centers)) return 'center';
  return 'left';
}

/**
 * The column a line stands in: the left and right reach of the lines stacked
 * above and below it at any size. Null when it stands alone on the page.
 */
export function columnEdges(
  line: TextLine,
  pageLines: readonly TextLine[]
): { left: number; right: number } | null {
  const column = pageLines.filter((other) => other !== line && overlap(other, line));
  if (column.length === 0) return null;
  return {
    left: Math.min(line.start, ...column.map((other) => other.start)),
    right: Math.max(line.end, ...column.map((other) => other.end)),
  };
}

/** How far in from the column's edge a line must start before it can be centred or flush right, in points. */
const INSET = 6;
/** How closely a line's middle must sit on its column's middle to be called centred, in points. */
const CENTRE_TOLERANCE = 2;

/**
 * A paragraph's alignment, with the page consulted for a single line: a title
 * centred over the body, or a date set flush right, says so only by where it
 * sits in its column. An edit that made a centred title grow to the right only
 * would leave it off centre.
 */
export function alignmentIn(
  lines: readonly TextLine[],
  pageLines: readonly TextLine[]
): TextAlignment {
  const [line] = lines;
  if (lines.length !== 1 || line === undefined) return alignmentOf(lines);
  const column = columnEdges(line, pageLines);
  // A line with company on its baseline is a table cell or a label, placed by its column.
  const shared = pageLines.some(
    (other) =>
      other !== line &&
      // A pleading's line number shares the baseline of every line and decides nothing.
      other.text.length > 3 &&
      Math.abs(other.baseline - line.baseline) <= 0.35 * Math.max(line.size, other.size)
  );
  if (column === null || shared) return 'left';
  if (line.start - column.left < INSET) return 'left';
  const offCentre = (line.start + line.end) / 2 - (column.left + column.right) / 2;
  if (Math.abs(offCentre) <= CENTRE_TOLERANCE) return 'center';
  return column.right - line.end <= EDGE_TOLERANCE ? 'right' : 'left';
}

/** Median baseline-to-baseline gap; the size itself for a single line. */
export function leadingOf(lines: readonly TextLine[]): number {
  if (lines.length < 2) return lines[0]?.size ?? 0;
  const gaps = lines
    .slice(1)
    .map((line, index) => (lines[index]?.baseline ?? 0) - line.baseline)
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? 0;
}
