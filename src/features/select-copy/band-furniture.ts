/**
 * What makes text at the paper's edge a running head or foot.
 *
 * It used to be enough to sit within six per cent of an edge: "furniture
 * whatever it says". On a document with half-inch margins that is where the
 * first page's attorney name and firm are typed, and they were dropped from
 * every copy and from the Word export's body. Position alone proves nothing.
 * Text at the edge is furniture when the document shows it again on another
 * page, or when its FORM is a running foot's: a page number, a Bates stamp, a
 * document number, a printed address or time (a browser's print footer), or,
 * at the foot only, a title line set in capitals. Text that is only on one
 * page and reads as text is that page's text.
 */

import { normalizeBandText } from './repeated-bands';

/** "3", "- 3 -", "Page 3", "Page 3 of 12", "3 / 12". */
const PAGE_FORM = /^(?:page\s+)?[-–—\s]*\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?[-–—\s]*$/i;
/** A document-management number: "4100-2200-0001.1", "#3559792-v3", "81288281.1". */
const DOCUMENT_ID = /^#?\d{4}-\d{4}-\d{4}(?:\.\d+)?_?$|^#?\d{6,}(?:[.-]v?\d+)?$/i;
/** A browser's print footer: an address, or a date and a time. */
const PRINT_STAMP = /https?:\/\/|www\.|^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}/i;
/** ASHFORD000123, ABC-000123, DEF_0001 — a prefix welded to a long number. */
const BATES = /^[A-Za-z][A-Za-z0-9]{0,19}[ _.-]?\d{3,10}$/;

/** A line in capitals long enough to be a paper's short title, not a stray word. */
function isTitleLine(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '');
  return letters.length >= 12 && letters === letters.toUpperCase() && /\s/.test(text.trim());
}

/** Whether the text is a running head's or foot's by its form alone. */
export function isBandFurniture(role: 'header' | 'footer', raw: string): boolean {
  const text = raw.trim();
  if (text.length === 0) return true;
  if (
    PAGE_FORM.test(text) ||
    DOCUMENT_ID.test(text) ||
    PRINT_STAMP.test(text) ||
    BATES.test(text)
  ) {
    return true;
  }
  return role === 'footer' && isTitleLine(text);
}

/** Whether the document carries the same text (numbers aside) at the edge of another page. */
export function isSharedBandText(raw: string, shared: ReadonlySet<string>): boolean {
  return shared.has(normalizeBandText(raw));
}
