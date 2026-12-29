// #seam:page-moves
/**
 * What every change to a document did to its pages, kept by the main process
 * for as long as the document is open.
 *
 * A redaction mark says which version it was made on and on which page of it
 * (`MarkOrigin`). Before anything is burned, that page is followed from there to
 * today through this ledger: the page has to have come to where the mark now
 * is, and nothing it points at may have moved or been rewritten on the way. The
 * window follows moves too, so an attorney's marks stay in place; a mark it left
 * behind, or failed to clear, is refused here.
 *
 * The version a mark says it was made on is the window's word, and cannot be
 * checked here: a mark stamped with today's version on a page that still showed an
 * older one would pass. Only the window knows what was on screen, and it is the
 * window that makes no such mark (`src/features/page-moves/pages-now.ts`).
 */

import { countOf } from '@shared/plural';
import { pagesPhrase } from '@shared/page-phrase';
import { isRewritten } from '@shared/rewritten';
import type { MarkOrigin, PageMove, PdfRect, RedactionBox, Rewritten } from '@shared/types';

/** What a change rewrote, its pages numbered as they are after it. */
export type Touched = Rewritten;

/**
 * For a change that only adds to pages: a stamp, a number, a comment, a highlight,
 * a signature, a recognized text layer. What was there is where it was, so a mark
 * still points at it. A turn, a text edit or a whiteout names its pages instead, and
 * form answers the boxes of their fields; a change that says nothing is taken to
 * have rewritten every page.
 */
export const ADDS_ONLY: Touched = [];

export interface PageStep {
  move: PageMove | null;
  touched: Touched;
}

/** Undoing two changes that are one Undo step takes back what either did. */
export function bothTouched(first: Touched, second: Touched): Touched {
  return first === 'all' || second === 'all' ? 'all' : [...new Set([...first, ...second])];
}

/** The page a step leaves `page` on, or null when it went, changed under `rect`, or cannot be followed. */
function after(page: number, rect: PdfRect, { move, touched }: PageStep): number | null {
  if (move !== null && !('map' in move)) return null;
  const landed = move === null ? page : (move.map[page - 1] ?? null);
  return landed === null || isRewritten(touched, landed, rect) ? null : landed;
}

/** Where the page a mark was made on is now, unchanged under it; null when there is no such page. */
function whereNow(steps: readonly PageStep[], made: MarkOrigin, rect: PdfRect): number | null {
  if (made.revision < 0 || made.revision > steps.length) return null;
  let page: number | null = made.page;
  for (const step of steps.slice(made.revision)) {
    page = after(page, rect, step);
    if (page === null) return null;
  }
  return page;
}

/** Throws unless every mark is on the very page it was made on. */
export function refuseStaleMarks(steps: readonly PageStep[], marks: readonly RedactionBox[]): void {
  const stale = marks.filter(
    ({ page, made, rect }) => made === undefined || whereNow(steps, made, rect) !== page
  );
  if (stale.length === 0) return;
  const pages = [...new Set(stale.map(({ page }) => page))].sort((a, b) => a - b);
  throw new Error(
    `The redaction was NOT applied: ${countOf(stale.length, 'mark')} on ${pagesPhrase(pages)} ` +
      `${stale.length === 1 ? 'was' : 'were'} made before the document changed there. ` +
      'The original document was not changed. Delete those marks, mark the text again, then apply.'
  );
}
