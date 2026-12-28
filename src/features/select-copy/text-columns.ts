/**
 * Finding two side-by-side blocks on a page, so they are read one after the
 * other.
 *
 * A pleading's caption is two blocks – the parties on the left, the case number
 * and the title on the right – and a newsletter page is two columns. Read row
 * by row they interleave: "Plaintiff, PLAINTIFF'S OPPOSITION vs. TO
 * DEFENDANT'S MOTION". The rows that share one empty gutter are found here, on
 * the WHOLE page rather than on what happens to be selected, so a drag inside
 * one block and a drag across both are judged against the same layout.
 *
 * The standard California caption puts a column of ")" between its blocks, or
 * rules a box. The marks are found with the blocks and are not text anybody
 * means to copy (see `Side`).
 *
 * Deliberately narrow, because the opposite mistake is as bad: a table is read
 * ACROSS. So only exactly two blocks count, the gutter has to hold for at least
 * two rows with text on both sides, and three shapes are left as rows: a
 * right-hand block of nothing but numbers (a table of contents), a left-hand
 * block of labels ("Q." and "A.", "Date:"), and anything with a second gutter
 * (a table of three columns or more).
 */

import { centerX, centerY, groupIntoLines, median, rightOf } from './item-geometry';
import type { PositionedItem } from './item-geometry';

/** Which part of a block a run of text is. A 'mark' is the caption's ")" or rule, never copied. */
export type Side = 'left' | 'right' | 'mark';

export interface BlockTag {
  /** Side-by-side blocks on the page count up from 1. */
  block: number;
  side: Side;
}

/** A blank at least this wide, in points, may be a gutter... */
const MIN_GUTTER_PT = 14;

/** ... and at least this many type sizes: a loose word space in large type is not one. */
const GUTTER_TYPE_SIZES = 1.2;

/** The gutter shared by a run of rows has to stay at least this wide. */
const MIN_SHARED_GUTTER_PT = 10;

/** Fewer rows than this with text on both sides is a coincidence. */
const MIN_PAIRED_ROWS = 2;

/** A row joins a block when it is no further off than the block's widest line step, times this. */
const PITCH_SLACK = 1.6;

/** The second row of a block, before any step is known, may be this many type sizes below the first. */
const FIRST_STEP_TYPE_SIZES = 4;

/** A right-hand block this numeric is a column of page numbers or amounts. */
const NUMERIC_SHARE = 0.8;

/** A left-hand block this full of labels is a list of label and value, read across. */
const LABEL_SHARE = 0.5;

interface Gutter {
  left: number;
  right: number;
}

interface Row {
  /** Words, left to right. */
  words: PositionedItem[];
  /** Runs of nothing but ")" or rule characters. */
  marks: PositionedItem[];
  y: number;
}

interface Block {
  start: number;
  /** One past the last row. */
  end: number;
  gutter: Gutter;
  paired: number;
}

/** A caption's ")" column, a "|" or ":" rule, or a line drawn in underscores or dashes. */
export function isRuleMark(text: string): boolean {
  return /^[)(|\][}{:_=\-\u2013\u2014\s]+$/.test(text) && text.trim() !== '';
}

function rowsOf(items: readonly PositionedItem[]): Row[] {
  return groupIntoLines(items).map((line) => ({
    words: line.filter((item) => !isRuleMark(item.item.str)),
    marks: line.filter((item) => isRuleMark(item.item.str)),
    y: median(line.map((item) => centerY(item.box))),
  }));
}

/** The blanks in one row wide enough to be where a gutter starts. */
function gapsIn(row: Row): Gutter[] {
  const gaps: Gutter[] = [];
  for (let index = 1; index < row.words.length; index += 1) {
    const before = row.words[index - 1];
    const after = row.words[index];
    if (before === undefined || after === undefined) continue;
    const left = rightOf(before.box);
    const wide = Math.max(MIN_GUTTER_PT, GUTTER_TYPE_SIZES * after.box.height);
    if (after.box.x - left >= wide) gaps.push({ left, right: after.box.x });
  }
  return gaps;
}

function isLeftOf(item: PositionedItem, gutter: Gutter): boolean {
  return centerX(item.box) < (gutter.left + gutter.right) / 2;
}

/** The gutter once this row is added to it, or null when a word of the row runs through it. */
function narrowed(gutter: Gutter, row: Row): Gutter | null {
  let { left, right } = gutter;
  for (const word of row.words) {
    if (isLeftOf(word, gutter)) left = Math.max(left, rightOf(word.box));
    else right = Math.min(right, word.box.x);
  }
  return right - left >= MIN_SHARED_GUTTER_PT ? { left, right } : null;
}

function isPaired(row: Row, gutter: Gutter): boolean {
  return (
    row.words.some((word) => isLeftOf(word, gutter)) &&
    row.words.some((word) => !isLeftOf(word, gutter))
  );
}

/** The widest step between two rows of the block so far; 0 before it has two rows. */
function leadingOf(rows: readonly Row[], from: number, to: number): number {
  let widest = 0;
  for (let index = from + 1; index < to; index += 1) {
    widest = Math.max(widest, (rows[index - 1]?.y ?? 0) - (rows[index]?.y ?? 0));
  }
  return widest;
}

/** A blank line or two is still the same block; a stretch of empty page is not. */
function isTooFarApart(leading: number, upper: Row, lower: Row): boolean {
  const height = Math.max(...[...lower.words, ...lower.marks].map((item) => item.box.height), 1);
  const allowed = leading > 0 ? leading * PITCH_SLACK : height * FIRST_STEP_TYPE_SIZES;
  return upper.y - lower.y > allowed;
}

/** The block that starts at `start` around one of its blanks, grown down the page. */
function grow(rows: readonly Row[], start: number, from: Gutter): Block {
  let gutter = from;
  let end = start + 1;
  let paired = 1;
  for (; end < rows.length; end += 1) {
    const row = rows[end];
    const next = row === undefined ? null : narrowed(gutter, row);
    if (row === undefined || next === null) break;
    const above = rows[end - 1];
    if (above !== undefined && isTooFarApart(leadingOf(rows, start, end), above, row)) break;
    if (isPaired(row, next)) paired += 1;
    gutter = next;
  }
  return { start, end, gutter, paired };
}

/** The best block starting at this row: the blank that holds for the most rows with text both sides. */
function blockAt(rows: readonly Row[], start: number): Block | null {
  const row = rows[start];
  if (row === undefined) return null;
  let best: Block | null = null;
  for (const gap of gapsIn(row)) {
    const block = grow(rows, start, gap);
    if (best === null || block.paired > best.paired) best = block;
  }
  return best !== null && best.paired >= MIN_PAIRED_ROWS ? best : null;
}

function wordsOf(rows: readonly Row[], block: Block, left: boolean): PositionedItem[][] {
  return rows
    .slice(block.start, block.end)
    .map((row) => row.words.filter((word) => isLeftOf(word, block.gutter) === left))
    .filter((cell) => cell.length > 0);
}

function textOf(cell: readonly PositionedItem[]): string {
  return cell.map((item) => item.item.str.trim()).join(' ');
}

function isNumeric(cell: readonly PositionedItem[]): boolean {
  return /^[\d\s.,:;$%()ivxlcdm-]+$/i.test(textOf(cell));
}

/** "Q.", "A", "1.", "(a)", "Date:" – the left half of a label-and-value row. */
function isLabel(cell: readonly PositionedItem[]): boolean {
  const text = textOf(cell);
  return /^[([]?[A-Za-z0-9]{1,3}[.)\]:]?$/.test(text) || /^\S+:$/.test(text);
}

function share(cells: readonly PositionedItem[][], test: (cell: PositionedItem[]) => boolean) {
  return cells.length === 0 ? 1 : cells.filter(test).length / cells.length;
}

/** True when a second blank runs the whole height of the block: three columns or more. */
function hasSecondGutter(rows: readonly Row[], block: Block): boolean {
  const spans = rows
    .slice(block.start, block.end)
    .flatMap((row) => row.words.map((word) => ({ from: word.box.x, to: rightOf(word.box) })))
    .sort((a, b) => a.from - b.from);
  let reach = spans[0]?.to ?? 0;
  let blanks = 0;
  for (const span of spans) {
    if (span.from - reach >= MIN_SHARED_GUTTER_PT) blanks += 1;
    reach = Math.max(reach, span.to);
  }
  return blanks > 1;
}

/** A table of contents, a list of labels, or a table: shapes that are read across. */
function readsAsRows(rows: readonly Row[], block: Block): boolean {
  if (share(wordsOf(rows, block, false), isNumeric) >= NUMERIC_SHARE) return true;
  if (share(wordsOf(rows, block, true), isLabel) >= LABEL_SHARE) return true;
  return hasSecondGutter(rows, block);
}

/**
 * Rows just above a block with text on one side only are part of it: the ")"
 * column, or the title, often starts a line before the other block does.
 */
function reachUp(rows: readonly Row[], block: Block, floor: number): Block {
  const leading = leadingOf(rows, block.start, block.end);
  let start = block.start;
  while (start > floor) {
    const row = rows[start - 1];
    const below = rows[start];
    if (row === undefined || below === undefined) break;
    const fits = narrowed(block.gutter, row) !== null && !isPaired(row, block.gutter);
    if (!fits || isTooFarApart(leading, row, below)) break;
    start -= 1;
  }
  return { ...block, start };
}

function tagRows(rows: readonly Row[], block: Block, id: number, tags: Map<number, BlockTag>) {
  for (const row of rows.slice(block.start, block.end)) {
    for (const mark of row.marks) tags.set(mark.itemIndex, { block: id, side: 'mark' });
    for (const word of row.words) {
      const side = isLeftOf(word, block.gutter) ? 'left' : 'right';
      tags.set(word.itemIndex, { block: id, side });
    }
  }
}

/**
 * Every run of text that belongs to a pair of side-by-side blocks, by item
 * index. `items` are one page's (or one mini-page's) words; anything not in
 * the answer is ordinary full-width text.
 */
export function findBlocks(items: readonly PositionedItem[]): Map<number, BlockTag> {
  const rows = rowsOf(items.filter((item) => item.item.str.trim() !== ''));
  const tags = new Map<number, BlockTag>();
  let id = 0;
  let index = 0;
  let floor = 0;
  while (index < rows.length) {
    const found = blockAt(rows, index);
    if (found === null || readsAsRows(rows, found)) {
      index += 1;
      continue;
    }
    id += 1;
    tagRows(rows, reachUp(rows, found, floor), id, tags);
    index = found.end;
    floor = found.end;
  }
  return tags;
}
