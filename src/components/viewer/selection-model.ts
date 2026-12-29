/**
 * The document's current selection, kept apart from the DOM.
 *
 * Only the pages near the window are in the DOM (./page-list), so the
 * browser's own selection forgets every page that scrolls away: Select All in
 * a 500-page file "selected" three pages, and a drag from page 1 to page 8 kept
 * pages 5 to 8. What the attorney selected is held here as two positions in the
 * document. Copy and the selection menu read THIS, and the selection lane reads
 * the text between the two positions from the file.
 *
 * ./use-document-selection keeps it in step with the mouse and the keyboard.
 */

import type { DocumentRange } from '../../lib/document-range';
import { whyNotMarked, type PagesRead } from '../../features/page-moves/pages-now';

interface Held {
  docId: string;
  range: DocumentRange;
  /** What its pages showed when the selection was made; null while one was still the old page. */
  read: PagesRead | null;
}

let held: Held | null = null;
let pins = 0;
const layerListeners = new Set<() => void>();

/** What is selected in this document, or null. */
export function documentSelection(docId: string | null): DocumentRange | null {
  return held !== null && held.docId === docId ? held.range : null;
}

export function holdSelection(
  docId: string,
  range: DocumentRange | null,
  read: PagesRead | null
): void {
  if (range === null) {
    held = null;
    return;
  }
  const isWhole = whyNotMarked(docId, range.start.page, range.end.page) === null;
  held = { docId, range, read: isWhole ? read : null };
}

/**
 * The version the selection was made on (`#seam:page-moves`). Words selected on a
 * page that had not been redrawn yet are positions in a text that is gone: they
 * may be read again and copied, and never become a redaction mark.
 */
export function selectionReadOn(docId: string): PagesRead | null {
  return held !== null && held.docId === docId ? held.read : null;
}

/** Forget the selection if it belongs to this document (it closed, or its text changed). */
export function releaseSelection(docId: string): void {
  if (held?.docId === docId) held = null;
}

/**
 * Keeps the selection while something else borrows the browser's: the cite
 * prefix box in the selection menu takes the caret, and the passage the menu is
 * about must still be selected when it gives the caret back.
 */
export function pinSelection(): () => void {
  pins += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pins -= 1;
    showHeldSelection();
  };
}

export function isSelectionPinned(): boolean {
  return pins > 0;
}

/** Called when the held selection should be drawn again: a page's text arrived, or a pin let go. */
export function onShowSelection(listener: () => void): () => void {
  layerListeners.add(listener);
  return () => layerListeners.delete(listener);
}

export function showHeldSelection(): void {
  for (const listener of layerListeners) listener();
}
