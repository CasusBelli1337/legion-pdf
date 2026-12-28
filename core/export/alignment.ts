/**
 * How a paragraph's lines are set: centred, flush right, justified or flush
 * left, read off their edges against the body frame.
 */

import type { Alignment, BodyFrame, Line } from './model';

/** Edge equality, × type size. */
export const EDGE = 0.5;
/** A line ending this close to the measure, points, was set to it, not broken ragged. */
const FULL_LINE = 1;

/**
 * Equal room either side, and some room — a heading, a caption, a signature
 * line. Measured against the margins and against the text block, since a
 * document set narrower than its margins centres within its own width.
 */
export function isCentered(line: Line, frame: BodyFrame): boolean {
  return [frame.right, frame.textRight].some((right) => {
    const leftGap = line.x - frame.left;
    const rightGap = right - line.right;
    const tolerance = Math.max(2, 0.04 * (right - frame.left));
    const room = 2 * line.sizePt;
    return leftGap > room && rightGap > room && Math.abs(leftGap - rightGap) <= tolerance;
  });
}

/**
 * Two lines: a first line that ends exactly at the measure was stretched to
 * it. Set flush left with room to spare, the second line's first word fits on
 * the end of the first in Word and the paragraph comes out a line short.
 */
function isJustifiedPair(lines: readonly Line[], textRight: number): boolean {
  const [first, second] = lines;
  if (first === undefined || second === undefined) return false;
  return Math.abs(first.right - textRight) <= FULL_LINE && second.right < first.right;
}

/**
 * Full lines that end at one right edge, flush left, save the last. Judged on
 * the paragraph's own lines: the page's widest text may be a caption cell
 * that sits past the margin, and the body must not be measured against it.
 */
function isJustified(lines: readonly Line[], tolerance: number, textRight: number): boolean {
  const first = lines[0];
  if (lines.length === 2) return isJustifiedPair(lines, textRight);
  if (first === undefined || lines.length < 3) return false;
  const body = lines.slice(0, -1);
  const widest = Math.max(...body.map((line) => line.right));
  // The first line may be indented (or hang): only the lines after it share an edge.
  const left = lines[1]?.x ?? first.x;
  return (
    body.every((line) => Math.abs(line.right - widest) <= tolerance) &&
    lines.slice(1).every((line) => Math.abs(line.x - left) <= tolerance)
  );
}

/**
 * Every line after the first starts at one left edge: a block set flush left.
 * Right-aligned lines start wherever their length puts them. Two lines prove
 * it only when the second starts at the margin itself.
 */
function flushLeftAfterFirst(lines: readonly Line[], frame: BodyFrame, tolerance: number): boolean {
  const rest = lines.slice(1);
  const left = rest[0]?.x;
  if (left === undefined || rest.some((line) => Math.abs(line.x - left) > tolerance)) return false;
  return rest.length >= 2 || Math.abs(left - frame.left) <= tolerance;
}

/**
 * How lines that ALL reach the right edge are set, or null when they are an
 * ordinary block. A justified paragraph cut off by the foot of the page ends
 * on a full line — an indented first line over lines that all reach the right
 * edge — and that is not right-aligned text, whose lines start wherever their
 * length puts them.
 */
function flushRightAlignment(
  lines: readonly Line[],
  frame: BodyFrame,
  tolerance: number
): Alignment | null {
  const first = lines[0];
  if (first === undefined) return null;
  if (lines.some((line) => Math.abs(line.right - frame.textRight) > tolerance)) return null;
  const lefts = lines.map((line) => line.x);
  const spread = Math.max(...lefts) - Math.min(...lefts);
  if (lines.length === 1) return first.x - frame.left > 2 * first.sizePt ? 'right' : null;
  if (spread <= tolerance) return null;
  return flushLeftAfterFirst(lines, frame, tolerance) ? 'justify' : 'right';
}

export function alignmentOf(lines: readonly Line[], frame: BodyFrame): Alignment {
  const first = lines[0];
  if (first === undefined) return 'left';
  const tolerance = Math.max(2, EDGE * first.sizePt);
  if (lines.every((line) => isCentered(line, frame))) return 'center';
  const flushRight = flushRightAlignment(lines, frame, tolerance);
  if (flushRight !== null) return flushRight;
  return isJustified(lines, tolerance, frame.textRight) ? 'justify' : 'left';
}
