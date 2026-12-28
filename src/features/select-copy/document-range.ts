/**
 * A selection kept as two positions in the document (lib/document-range), turned back
 * into the stretches of text it covers on each page.
 *
 * The window is checked against the page it is cut from, every time: a range
 * that points outside the document, or runs backwards, is refused out loud
 * rather than read as "nothing selected".
 */

import { comparePositions } from '../../lib/document-range';
import type { DocumentPosition, DocumentRange } from '../../lib/document-range';
import type { TextSlice } from './smart-text';

function isPosition(value: unknown): value is DocumentPosition {
  if (typeof value !== 'object' || value === null) return false;
  const { page, itemIndex, offset } = value as Partial<DocumentPosition>;
  return typeof page === 'number' && typeof itemIndex === 'number' && typeof offset === 'number';
}

export function isDocumentRange(value: unknown): value is DocumentRange {
  if (typeof value !== 'object' || value === null) return false;
  const { start, end } = value as Partial<DocumentRange>;
  return isPosition(start) && isPosition(end);
}

/** Every page the range touches, in order. Throws when the range is not inside the document. */
export function pagesOfRange(range: DocumentRange, pageCount: number): number[] {
  const { start, end } = range;
  const inside = start.page >= 1 && end.page <= pageCount && comparePositions(start, end) <= 0;
  if (!inside || !Number.isInteger(start.page) || !Number.isInteger(end.page)) {
    throw new RangeError(
      `The selection (page ${start.page} to page ${end.page}) is not inside this ${pageCount}-page document.`
    );
  }
  const pages: number[] = [];
  for (let page = start.page; page <= end.page; page += 1) pages.push(page);
  return pages;
}

/**
 * The range's share of one page, item by item. `lengths` is the length of each
 * of the page's text items, in item order.
 */
export function slicesOnPage(
  range: DocumentRange,
  page: number,
  lengths: readonly number[]
): TextSlice[] {
  const first = page === range.start.page ? range.start : { itemIndex: 0, offset: 0 };
  const last =
    page === range.end.page ? range.end : { itemIndex: lengths.length, offset: Infinity };
  const slices: TextSlice[] = [];
  const stop = Math.min(last.itemIndex, lengths.length - 1);
  for (let itemIndex = Math.max(0, first.itemIndex); itemIndex <= stop; itemIndex += 1) {
    const length = lengths[itemIndex] ?? 0;
    const from = itemIndex === first.itemIndex ? Math.min(first.offset, length) : 0;
    const to = itemIndex === last.itemIndex ? Math.min(last.offset, length) : length;
    if (to > from) slices.push({ itemIndex, from, to });
  }
  return slices;
}
