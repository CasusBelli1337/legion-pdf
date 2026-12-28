/**
 * From lines to the paragraph the attorney clicked: which lines belong
 * together. How the paragraph then sits (alignment, column, leading) is
 * `paragraph-shape.ts`.
 *
 * Pure: no PDF objects, only the lines text-lines.ts made, so the rules are
 * unit tested on synthetic glyphs.
 */

import { lineNumbersOf } from './line-numbers';
import { WORD_GAP, type TextLine } from './text-lines';

/** Baseline gaps above this many sizes are a paragraph break, not a line (Word's double spacing is 2.3). */
const MAX_LEADING = 2.6;
/** How closely edges must agree to count as aligned, in points. */
export const EDGE_TOLERANCE = 1.5;
/** Text this short to the LEFT of a line is a label (a line number, "Q.", "FROM:"), not a table cell. */
const LABEL_LENGTH = 8;

export function overlap(first: TextLine, second: TextLine): boolean {
  const shared = Math.min(first.end, second.end) - Math.max(first.start, second.start);
  return shared > 0.3 * Math.min(first.end - first.start, second.end - second.start);
}

/** Whether `lower` sits under `upper` the way one line of a passage sits under the last. */
function stacked(upper: TextLine, lower: TextLine): boolean {
  const gap = upper.baseline - lower.baseline;
  const size = Math.max(upper.size, lower.size);
  if (gap <= 0 || gap > MAX_LEADING * size) return false;
  if (Math.abs(upper.size - lower.size) > 0.6) return false;
  return overlap(upper, lower);
}

/**
 * What stands in front of a list item or a line of testimony: a bullet, "1.", "(a)", "iv)",
 * "Q.", "A:". A short table cell ("to 2013)") is not one.
 */
const LIST_LABEL = /^(?:[•●○▪■◦‣·–—-]|\(?[0-9A-Za-z]{1,4}[.):])$/;

/** How far, in sizes, a label may stand from its item: a tab stop, not the other side of a caption. */
const LABEL_REACH = 4;

/** Whether `left` is a label of `right` ("Q.", "2.", a bullet), not a word across the page ("vs."). */
function labels(left: TextLine, right: TextLine, numbering: ReadonlySet<TextLine>): boolean {
  if (numbering.has(left) || !LIST_LABEL.test(left.text)) return false;
  return right.start - left.end <= LABEL_REACH * Math.max(left.size, right.size);
}

interface Neighbours {
  /** Lines with a neighbour on their own baseline that is more than a label: a table's rows. */
  beside: Set<TextLine>;
  /** Lines with a label of their own to the left ("2.", "Q.", a bullet): each starts an item. */
  labelled: Set<TextLine>;
}

/** Worked out once per page of lines. */
const neighbourCache = new WeakMap<readonly TextLine[], Neighbours>();

function neighboursOf(lines: readonly TextLine[]): Neighbours {
  const known = neighbourCache.get(lines);
  if (known !== undefined) return known;
  const found: Neighbours = { beside: new Set(), labelled: new Set() };
  const numbering = lineNumbersOf(lines);
  lines.forEach((line, index) => {
    for (const other of lines.slice(index + 1)) {
      if (Math.abs(other.baseline - line.baseline) > 0.35 * Math.max(line.size, other.size)) {
        continue;
      }
      const [left, right] = line.start <= other.start ? [line, other] : [other, line];
      // Whatever stands to the right of a line is another cell; to its left, only real text is.
      found.beside.add(left);
      if (left.text.length > LABEL_LENGTH) found.beside.add(right);
      else if (labels(left, right, numbering)) found.labelled.add(right);
    }
  });
  neighbourCache.set(lines, found);
  return found;
}

/**
 * What the file itself says about two lines, when it says anything. A tagged
 * file (Word, Acrobat, LibreOffice) files every piece of text under a
 * paragraph, table cell or list item, so two lines under different elements are
 * different paragraphs however well they would read together. An untagged
 * table shows itself another way: its rows have neighbours, and two lines that
 * each sit beside another cell are two rows, not one cell's wrapped text.
 */
function sameParagraphByStructure(upper: TextLine, lower: TextLine, walk: Walk): boolean {
  if (upper.tagLast !== null && lower.tagFirst !== null) return upper.tagLast === lower.tagFirst;
  if (walk.beside.has(upper) && walk.beside.has(lower)) return false;
  // A line with its own label begins an item of a list, however full the line above it is.
  return !walk.labelled.has(lower);
}

/**
 * Whether `lower` continues `upper`'s paragraph. The break test is the one
 * typesetters use: if the next line's first word would have fitted on this
 * line, the line ended on purpose, and a paragraph ends with it.
 */
function joinable(upper: TextLine, lower: TextLine, rightEdge: number, walk: Walk): boolean {
  if (!stacked(upper, lower)) return false;
  if (!sameParagraphByStructure(upper, lower, walk)) return false;
  const size = Math.max(upper.size, lower.size);
  const room = rightEdge - upper.end;
  return room < lower.firstWordWidth + WORD_GAP * size + EDGE_TOLERANCE;
}

type Walk = Neighbours;

/** The column around a line: the lines overlapping it, gathered by baseline, top to bottom. */
type Column = TextLine[][];

/**
 * The lines of `seed`'s column: those overlapping it, and those stacked right
 * against one of those. The second step is for a paragraph's short last line
 * ("publicly."): its indented first line misses it altogether while sitting
 * squarely over the full lines between them, and without that line the walk
 * up from the last line met a gap and stopped one line short. Two outlines then
 * claimed the middle line, one drawn straight through it.
 */
function columnMembers(lines: readonly TextLine[], seed: TextLine): TextLine[] {
  const near = lines.filter((line) => line === seed || overlap(line, seed));
  const inNear = new Set(near);
  return lines.filter(
    (line) => inNear.has(line) || near.some((other) => stacked(line, other) || stacked(other, line))
  );
}

function columnOf(lines: readonly TextLine[], seed: TextLine): Column {
  const rows: Column = [];
  const members = columnMembers(lines, seed).sort((a, b) => b.baseline - a.baseline);
  for (const line of members) {
    const row = rows.at(-1);
    const top = row?.[0];
    const shares =
      top !== undefined &&
      Math.abs(top.baseline - line.baseline) <= 0.35 * Math.max(top.size, line.size);
    if (row !== undefined && shares) row.push(line);
    else rows.push([line]);
  }
  return rows;
}

/** The line in `row` that sits most squarely under (or over) `line`. */
function facing(row: readonly TextLine[] | undefined, line: TextLine): TextLine | undefined {
  let best: TextLine | undefined;
  let bestShared = 0;
  for (const other of row ?? []) {
    const shared = Math.min(line.end, other.end) - Math.max(line.start, other.start);
    if (shared > bestShared) {
      best = other;
      bestShared = shared;
    }
  }
  return best;
}

/**
 * The right margin the paragraph-break test measures against: the furthest any
 * line reaches in the unbroken passage around row `at` — the rows stacked one
 * under another at one size, whatever paragraphs they form. Not the whole
 * column's: a memo's indented "RE:" block is set to a narrower measure than the
 * body text below the rule, and judged against the body's margin every one of
 * its lines looked as if it had stopped short on purpose.
 */
function passageRightEdge(column: Column, at: number): number {
  const linked = (upper: number): boolean =>
    (column[upper] ?? []).some((above) =>
      (column[upper + 1] ?? []).some((below) => stacked(above, below))
    );
  let first = at;
  let last = at;
  while (first > 0 && linked(first - 1)) first -= 1;
  while (last < column.length - 1 && linked(last)) last += 1;
  return Math.max(...column.slice(first, last + 1).flatMap((row) => row.map((line) => line.end)));
}

/**
 * Whether two lines that are both BELOW a paragraph's first line are set to the
 * same edge. A first line may be indented or hang; the lines after it share a
 * left edge (or a centre, or a right edge). A list label under a paragraph, or
 * the next heading, starts somewhere else.
 */
function sameEdge(first: TextLine, second: TextLine): boolean {
  const close = (a: number, b: number): boolean => Math.abs(a - b) <= EDGE_TOLERANCE;
  return (
    close(first.start, second.start) ||
    close(first.end, second.end) ||
    close((first.start + first.end) / 2, (second.start + second.end) / 2)
  );
}

/**
 * The line set right under `lower` on `upper`'s side of it: the nearest
 * baseline below, within a leading, among the lines `upper` overlaps. Not one
 * `lower` must overlap — under an indented first line sits a line that starts
 * further left, and it may be one short word.
 */
function lineUnder(reach: Reach, lower: TextLine, upper: TextLine): TextLine | undefined {
  let found: TextLine | undefined;
  for (const line of reach.lines) {
    const gap = lower.baseline - line.baseline;
    const near = gap > 0 && gap <= MAX_LEADING * Math.max(lower.size, line.size);
    if (near && overlap(line, upper) && (found === undefined || line.baseline > found.baseline))
      found = line;
  }
  return found;
}

/**
 * Whether `lower` is the indented first line of the NEXT paragraph rather than
 * more of `upper`'s: it starts further in, and the line under it comes back out
 * to `upper`'s edge. A declaration's numbered paragraphs are set that way with
 * no blank line between them, and a paragraph whose last line happened to run
 * to the margin ("…attached as Exhibit A.") looked as if it ran on into the
 * next one ("6. The guarantor's…"): the walks from its lines then disagreed and
 * split it in two. A hanging indent comes back out only at its next item, so a
 * hanging item of two lines reads as two paragraphs; one of three or more does not.
 */
function opensIndented(upper: TextLine, lower: TextLine, reach: Reach): boolean {
  if (lower.start - upper.start <= EDGE_TOLERANCE) return false;
  const below = lineUnder(reach, lower, upper);
  return below !== undefined && Math.abs(below.start - upper.start) <= EDGE_TOLERANCE;
}

interface Reach {
  /** Every line on the page. */
  lines: readonly TextLine[];
  column: Column;
  /** Row of the column the walk started on. */
  at: number;
  rightEdge: number;
  walk: Walk;
}

/** Adds the lines below the last of `lines` for as long as they continue it. */
function growDown(lines: TextLine[], reach: Reach): void {
  for (let row = reach.at + 1; row < reach.column.length; row += 1) {
    const last = lines.at(-1);
    const next = last === undefined ? undefined : facing(reach.column[row], last);
    if (last === undefined || next === undefined) return;
    if (!joinable(last, next, reach.rightEdge, reach.walk)) return;
    if (lines.length > 1 && !sameEdge(last, next)) return;
    if (opensIndented(last, next, reach)) return;
    lines.push(next);
  }
}

/** Adds the lines above the first of `lines` for as long as it continues them. */
function growUp(lines: TextLine[], reach: Reach): void {
  for (let row = reach.at - 1; row >= 0; row -= 1) {
    const [top, second] = lines;
    const previous = top === undefined ? undefined : facing(reach.column[row], top);
    if (top === undefined || previous === undefined) return;
    if (!joinable(previous, top, reach.rightEdge, reach.walk)) return;
    if (opensIndented(previous, top, reach)) return;
    // `top` stops being the first line, so it must now share an edge with the line under it.
    if (second !== undefined && !sameEdge(top, second)) return;
    lines.unshift(previous);
  }
}

/** The lines the paragraph walk reaches from `seed`, top to bottom. */
function reachFrom(lines: readonly TextLine[], seed: TextLine, walk: Walk): TextLine[] {
  const column = columnOf(lines, seed);
  const at = column.findIndex((row) => row.includes(seed));
  const reach: Reach = { lines, column, at, rightEdge: passageRightEdge(column, at), walk };
  const found = [seed];
  growDown(found, reach);
  growUp(found, reach);
  return found;
}

/**
 * Indices of the lines that form one paragraph with line `hit`, in reading
 * order. Only lines in the SAME COLUMN are considered — a pleading's line
 * numbers and a neighbouring column share baselines with the prose without
 * being part of it.
 *
 * A column is judged from the line the walk starts on, so a narrow label
 * ("RE:") can reach wider lines above it that would never reach it back. A
 * paragraph is the lines that agree with each other: a line stays only while
 * the walk from IT finds the starting line too, which is what makes clicking
 * any line of a paragraph open the same paragraph.
 */
export function paragraphAround(lines: readonly TextLine[], hit: number): number[] {
  const seed = lines[hit];
  if (seed === undefined) return [];
  const walk = neighboursOf(lines);
  const reach = reachFrom(lines, seed, walk);
  const at = reach.indexOf(seed);
  const agrees = (member: TextLine | undefined): boolean =>
    member !== undefined && (member === seed || reachFrom(lines, member, walk).includes(seed));
  let first = at;
  let last = at;
  while (first > 0 && agrees(reach[first - 1])) first -= 1;
  while (last < reach.length - 1 && agrees(reach[last + 1])) last += 1;
  return reach.slice(first, last + 1).map((line) => lines.indexOf(line));
}
