/**
 * Is there room on the page for what the attorney typed?
 *
 * The page does not reflow: a paragraph that grows a line grows it downwards
 * into whatever is there, and a table cell that grows runs into the next cell.
 * Printing new words over old ones is damage the attorney may not notice until
 * it is filed, so every line the edit would draw is checked against everything
 * else on the page first, and an edit with nowhere to go is refused — while the
 * box is still open and the text can still be shortened.
 */

import { shownFrame } from '@core/page-frame';
import type { PdfRect } from '@shared/types';
import type { PageText } from './inspect-text';
import type { Plan, PlanRow } from './plan-edit';
import { fromFrame, type TextLine } from './text-lines';

const INSTEAD = 'Shorten it, or use Cover and retype to rebuild this part of the page.';

/** How close two baselines must be, in sizes, for their text to print over each other. */
const SAME_BAND = 0.8;
/** The clear space kept between new words and the text beside them, in sizes. */
const CLEARANCE = 0.2;

interface Extent {
  start: number;
  end: number;
  baseline: number;
}

function extentOf(row: PlanRow): Extent | null {
  const first = row.line.words[0];
  const last = row.line.words.at(-1);
  if (first === undefined || last === undefined) return null;
  return { start: first.along, end: last.along + last.width, baseline: row.baseline };
}

function crosses(extent: Extent, other: TextLine, size: number): boolean {
  if (Math.abs(other.baseline - extent.baseline) >= SAME_BAND * Math.max(size, other.size)) {
    return false;
  }
  const clearance = CLEARANCE * size;
  return extent.start < other.end + clearance && extent.end > other.start - clearance;
}

/** The upright box a line of text at `extent` inks, in user space. */
function boxOf(extent: Extent, size: number, angle: number): PdfRect {
  const corners = [
    fromFrame({ along: extent.start, across: extent.baseline - size * 0.2 }, angle),
    fromFrame({ along: extent.end, across: extent.baseline + size * 0.7 }, angle),
  ];
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

function intersects(first: PdfRect, second: PdfRect): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
}

/** How many characters stand on the lines the paragraph has no room for. */
function overflowOf(plan: Plan): number {
  return plan.rows
    .filter((row) => row.line.row >= plan.found.lines.length)
    .reduce(
      (total, row) => total + row.line.words.reduce((sum, word) => sum + word.text.length + 1, 0),
      0
    );
}

function noRoomBelow(plan: Plan): RangeError {
  const extra = plan.rows.length - plan.found.lines.length;
  return new RangeError(
    `The new text needs ${extra} more ${extra === 1 ? 'line' : 'lines'} than the paragraph had, ` +
      'and there is no room: it would print over the text below. Shorten it by about ' +
      `${overflowOf(plan)} characters, or use Cover and retype to rebuild this part of the page.`
  );
}

function noRoomBeside(): RangeError {
  return new RangeError(
    `There is no room on this line for the new text: it would run into the text beside it. ${INSTEAD}`
  );
}

function offThePage(): RangeError {
  return new RangeError(
    `There is no room for the new text: it would run off the edge of the page. ${INSTEAD}`
  );
}

interface Room {
  plan: Plan;
  others: TextLine[];
  /** Text inside reusable graphics: visible on the page, absent from its lines. */
  nested: PdfRect[];
  page: PdfRect;
  size: number;
}

/** Whether `row` would print over something its old line (if it had one) did not already touch. */
function refuseRow(room: Room, row: PlanRow): void {
  const extent = extentOf(row);
  if (extent === null) return;
  const { found } = room.plan;
  const old = found.lines[row.line.row];
  const before: Extent | null =
    old === undefined ? null : { start: old.start, end: old.end, baseline: old.baseline };
  const isNew = (hit: (at: Extent) => boolean): boolean =>
    hit(extent) && !(before !== null && hit(before));
  const refusal = old === undefined ? noRoomBelow(room.plan) : noRoomBeside();
  for (const other of room.others) {
    if (isNew((at) => crosses(at, other, room.size))) throw refusal;
  }
  const inks = (at: Extent): boolean => {
    const box = boxOf(at, room.size, found.angle);
    return room.nested.some((glyph) => intersects(box, glyph));
  };
  if (isNew(inks)) throw refusal;
  const outside = (at: Extent): boolean => {
    const box = boxOf(at, room.size, found.angle);
    return (
      box.x < room.page.x ||
      box.y < room.page.y ||
      box.x + box.width > room.page.x + room.page.width ||
      box.y + box.height > room.page.y + room.page.height
    );
  };
  if (isNew(outside)) throw offThePage();
}

/** Throws, in the attorney's words, when any line the edit draws has nowhere to go. */
export function refuseWithoutRoom(pageText: PageText, plan: Plan): void {
  const own = new Set(plan.found.lines);
  const room: Room = {
    plan,
    others: plan.found.pageLines.filter((line) => !own.has(line)),
    nested: pageText.scan.nested.map((glyph) => glyph.box),
    page: shownFrame(pageText.page).crop,
    size: plan.found.block.font.sizePt,
  };
  for (const row of plan.rows) if (!row.kept) refuseRow(room, row);
}
