/**
 * Turning a drag across the page into text an attorney can paste into a brief.
 *
 * The naive answer — everything the browser thinks is selected, in DOM order —
 * gives you the margin numbers, the running head, the Bates stamp, and a hard
 * line break after every eleven words. This produces the opposite: body runs
 * only, in reading order (down the left mini-page of a condensed sheet before
 * the right one, and down the left of two side-by-side blocks before the
 * right), lines inside a paragraph joined with a space, paragraphs kept apart,
 * each question and answer of a transcript on its own line, and words broken
 * across a line put back together.
 */

import type { PdfRect } from '@shared/types';
import { centerY, groupIntoLines, quadForSlice, rightOf } from './item-geometry';
import type { PositionedItem } from './item-geometry';
import { regionOf } from './page-classifier';
import type { ClassifiedPage, Quadrant } from './page-classifier';
import type { CopiedLines } from './copy-check';
import { weldLines } from './line-seams';
import { blocksOf, copiedSlices } from './copied-slices';
import type { BlockTag, Side } from './text-columns';

/** Characters [from, to) of one text item. */
export interface TextSlice {
  itemIndex: number;
  from: number;
  to: number;
}

export interface PageSelection {
  page: ClassifiedPage;
  slices: readonly TextSlice[];
  /** The one block of a side-by-side pair the selection was kept to, when it was. */
  only?: { block: number; side: 'left' | 'right' };
}

/** One visual line of the selection, already in reading order. */
export interface SelectedLine {
  text: string;
  box: PdfRect;
  page: number;
  region: Quadrant;
  /** 0 for full-width text; side-by-side blocks on the page count up from 1. */
  column: number;
}

/** A gap wider than this fraction of the type size is a word space. */
const SPACE_FRACTION = 0.2;

function sliceOf(item: PositionedItem, slice: TextSlice): { text: string; box: PdfRect } {
  const from = Math.max(0, Math.min(slice.from, item.item.str.length));
  const to = Math.max(from, Math.min(slice.to, item.item.str.length));
  return { text: item.item.str.slice(from, to), box: quadForSlice(item.item, from, to) };
}

/** A selected stretch of body text, with the block it sits in when the page has side-by-side blocks. */
interface Piece extends PositionedItem {
  tag: BlockTag | undefined;
}

/** Body-role slices only, positioned – the non-body roles never reach the clipboard. */
function bodyPieces(selection: PageSelection): Piece[] {
  const pieces: Piece[] = [];
  for (const slice of copiedSlices(selection)) {
    const item = selection.page.positioned[slice.itemIndex];
    if (item === undefined) continue;
    const { text, box } = sliceOf(item, slice);
    if (text.trim().length === 0) continue;
    const tag = blocksOf(selection.page).get(slice.itemIndex);
    pieces.push({ itemIndex: item.itemIndex, item: { ...item.item, str: text }, box, tag });
  }
  return pieces;
}

function joinAcross(pieces: readonly PositionedItem[]): string {
  let text = '';
  let previous: PositionedItem | undefined;
  for (const piece of pieces) {
    const gap = previous === undefined ? 0 : piece.box.x - rightOf(previous.box);
    const needsSpace =
      previous !== undefined &&
      !/\s$/.test(text) &&
      !/^\s/.test(piece.item.str) &&
      gap > Math.max(1, piece.box.height * SPACE_FRACTION);
    text += needsSpace ? ` ${piece.item.str}` : piece.item.str;
    previous = piece;
  }
  return text.trim();
}

function boundsOf(pieces: readonly PositionedItem[]): PdfRect {
  const left = Math.min(...pieces.map((piece) => piece.box.x));
  const bottom = Math.min(...pieces.map((piece) => piece.box.y));
  const right = Math.max(...pieces.map((piece) => rightOf(piece.box)));
  const top = Math.max(...pieces.map((piece) => piece.box.y + piece.box.height));
  return { x: left, y: bottom, width: right - left, height: top - bottom };
}

/**
 * The mini-pages to read, in order. A quadrant that holds selected text but
 * has no numbered column of its own (the scan lost its margin) still has to be
 * read: leaving it out copied three quarters of a sheet without a word.
 */
function regionsToRead(page: ClassifiedPage, pieces: readonly PositionedItem[]): Quadrant[] {
  const regions = [...page.regions];
  for (const piece of pieces) {
    const region = regionOf(page, piece);
    if (!regions.includes(region)) regions.push(region);
  }
  return regions;
}

interface OrderedLine {
  pieces: Piece[];
  column: number;
  top: number;
}

function linesOf(pieces: readonly Piece[], column: number): OrderedLine[] {
  return groupIntoLines(pieces).map((line) => ({
    pieces: line as Piece[],
    column,
    top: Math.max(...line.map((piece) => centerY(piece.box))),
  }));
}

/**
 * One mini-page's pieces as lines in the order they are read: full-width text
 * as it comes down the page, and each pair of side-by-side blocks left then
 * right, placed where the pair starts.
 */
function inReadingOrder(pieces: readonly Piece[]): OrderedLine[] {
  const groups: Array<{ top: number; lines: OrderedLine[] }> = linesOf(
    pieces.filter((piece) => piece.tag === undefined),
    0
  ).map((line) => ({ top: line.top, lines: [line] }));
  const blocks = new Set(
    pieces.flatMap((piece) => (piece.tag === undefined ? [] : [piece.tag.block]))
  );
  for (const block of blocks) {
    const side = (wanted: Side): Piece[] =>
      pieces.filter((piece) => piece.tag?.block === block && piece.tag.side === wanted);
    const lines = [...linesOf(side('left'), block * 2 - 1), ...linesOf(side('right'), block * 2)];
    groups.push({ top: Math.max(...lines.map((line) => line.top)), lines });
  }
  return groups.sort((a, b) => b.top - a.top).flatMap((group) => group.lines);
}

/** One page's selected body text as ordered lines, mini-page by mini-page. */
export function linesForPage(selection: PageSelection): SelectedLine[] {
  const pieces = bodyPieces(selection);
  const lines: SelectedLine[] = [];
  for (const region of regionsToRead(selection.page, pieces)) {
    const inRegion = pieces.filter((piece) => regionOf(selection.page, piece) === region);
    for (const { pieces: line, column } of inReadingOrder(inRegion)) {
      const text = joinAcross(line);
      if (text.length === 0) continue;
      const page = selection.page.classification.page;
      lines.push({ text, box: boundsOf(line), page, region, column });
    }
  }
  return lines;
}

/** The whole selection as flowing text, pages in order, with the counts the copy check needs. */
export function copiedLinesFor(pages: readonly PageSelection[]): CopiedLines {
  const ordered = [...pages].sort(
    (a, b) => a.page.classification.page - b.page.classification.page
  );
  const linesByPage = new Map<number, number>();
  const lines: SelectedLine[] = [];
  for (const selection of ordered) {
    const own = linesForPage(selection);
    linesByPage.set(selection.page.classification.page, own.length);
    lines.push(...own);
  }
  return { ...weldLines(lines), lines: lines.length, linesByPage };
}

/** The whole selection as one flowing string, pages in order. */
export function smartTextFor(pages: readonly PageSelection[]): string {
  return copiedLinesFor(pages).text;
}
