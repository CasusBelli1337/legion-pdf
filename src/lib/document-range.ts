/**
 * A selection as the DOCUMENT knows it: two positions in its text.
 *
 * The viewer only keeps the pages near the window in the DOM, so a selection
 * that runs past them cannot be read off the screen. The viewer keeps it as a
 * range of positions and the selection lane reads the text between them from
 * the file. Both sides meet on this file, and neither imports the other for it.
 */

/** One caret position: before character `offset` of one text item of one page. */
export interface DocumentPosition {
  /** 1-based PDF page. */
  page: number;
  /** pdfjs textContent item index within the page. */
  itemIndex: number;
  offset: number;
}

/**
 * One of two side-by-side blocks on a page (a caption's parties, or its title).
 * `block` is the number the selection lane gave the pair on that page.
 */
export interface BlockSide {
  page: number;
  block: number;
  side: 'left' | 'right';
}

/** From `start` up to `end`. A position past the end of a page means "to the end of that page". */
export interface DocumentRange {
  start: DocumentPosition;
  end: DocumentPosition;
  /**
   * Set when the drag began in one block of a pair and never entered the other:
   * the other block's words lie between the two positions in the file's order,
   * but were not selected.
   */
  only?: BlockSide;
}

/** Past the last item of any page, and past the last character of any item. */
export const END_OF_PAGE = Number.MAX_SAFE_INTEGER;

/** Negative when `a` comes first in the document, positive when `b` does. */
export function comparePositions(a: DocumentPosition, b: DocumentPosition): number {
  return a.page - b.page || a.itemIndex - b.itemIndex || a.offset - b.offset;
}

/** Everything, first page to last: what Select All means. */
export function wholeDocument(pageCount: number): DocumentRange {
  return {
    start: { page: 1, itemIndex: 0, offset: 0 },
    end: { page: Math.max(1, pageCount), itemIndex: END_OF_PAGE, offset: END_OF_PAGE },
  };
}

/** True when `outer` holds all of `inner`. */
export function coversRange(outer: DocumentRange | null, inner: DocumentRange): boolean {
  if (outer === null) return false;
  return (
    comparePositions(outer.start, inner.start) <= 0 && comparePositions(outer.end, inner.end) >= 0
  );
}

/**
 * The selection a drag has made, from where it STARTED and what the screen
 * still shows of it. Scrolling during a drag takes the page it started on out
 * of the DOM, and the browser's own selection then begins at the first page
 * still there; the start is remembered here and put back.
 */
export function rangeFromDrag(anchor: DocumentPosition, onScreen: DocumentRange): DocumentRange {
  if (comparePositions(anchor, onScreen.start) < 0) return { ...onScreen, start: anchor };
  if (comparePositions(anchor, onScreen.end) > 0) return { ...onScreen, end: anchor };
  return onScreen;
}

/**
 * A Shift+click: the selection now runs to `to`. Its start stays when the
 * click is after it; a click before the start runs the selection back to the
 * click and keeps its end.
 */
export function extendRange(range: DocumentRange, to: DocumentPosition): DocumentRange {
  if (comparePositions(to, range.start) >= 0) return { start: range.start, end: to };
  return { start: to, end: range.end };
}
