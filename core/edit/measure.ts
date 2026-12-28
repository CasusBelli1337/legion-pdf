/**
 * The measure a paragraph is wrapped to: where its lines may start and how far
 * they may run. One answer for the engine that lays the new words out and for
 * the editor that shows them being typed — when the two disagreed, a heading
 * typed into a box as narrow as the heading wrapped word under word on screen
 * and was then saved on one line.
 */

import type { TextAlignment } from '@shared/types';
import { columnEdges } from './paragraph-shape';
import type { TextLine } from './text-lines';

export interface Measure {
  /** Left edge of the paragraph's body lines, along the baseline. */
  left: number;
  /** Right edge every line must stay inside. */
  right: number;
  /** How far the first line starts in from `left`. */
  firstIndent: number;
  /** Where the lines the paragraph already has start, top to bottom. */
  rowLeft: number[];
}

/** How near the text beside a line the new words may come, in sizes. */
const NEIGHBOUR_GAP = 0.5;

/** The nearest text standing to the right of the paragraph's lines, on their own baselines. */
function neighbourLimit(lines: readonly TextLine[], pageLines: readonly TextLine[]): number {
  const own = new Set(lines);
  let limit = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    for (const other of pageLines) {
      if (own.has(other) || other.start < line.end) continue;
      if (Math.abs(other.baseline - line.baseline) > 0.35 * Math.max(line.size, other.size)) {
        continue;
      }
      limit = Math.min(limit, other.start - NEIGHBOUR_GAP * line.size);
    }
  }
  return limit;
}

/**
 * A paragraph of several lines shows its own right edge — its full lines reach
 * it. A single line shows nothing, so it may run as far as the column it stands
 * in, and a centred or flush-right one is set across that whole column. Either
 * way it stops short of whatever stands beside it: the next cell of a table,
 * the other column.
 */
export function measureOf(
  lines: readonly TextLine[],
  pageLines: readonly TextLine[],
  alignment: TextAlignment
): Measure {
  const [first] = lines;
  const body = lines.length > 1 ? lines.slice(1) : lines;
  const left = Math.min(...body.map((line) => line.start));
  const ownRight = Math.max(...lines.map((line) => line.end));
  const column = first === undefined ? null : columnEdges(first, pageLines);
  const single = lines.length === 1 && column !== null;
  const spread = single && alignment !== 'left';
  const right = single ? Math.max(column.right, ownRight) : ownRight;
  return {
    left: spread ? column.left : left,
    right: Math.max(ownRight, Math.min(right, neighbourLimit(lines, pageLines))),
    firstIndent: lines.length > 1 ? (first?.start ?? left) - left : 0,
    rowLeft: lines.map((line) => line.start),
  };
}
