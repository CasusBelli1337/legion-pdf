/**
 * The words under the rows of the selection menu. Whole sentences that wrap,
 * never a clipped label: "CHECK CI…" told nobody what to check.
 */

import type { DocumentRange } from '../../lib/document-range';
import { isDocumentRange } from './document-range';
import { runsFromSelection } from './dom-selection';
import type { SelectedRun } from './dom-selection';
import type { ReadProgress, SelectionPayload } from './selection-payload';

export interface CiteHint {
  /** The cite as it will be pasted, e.g. "(Chen Decl. 2:4-5)". */
  cite: string | null;
  /** What the attorney should know before pasting it. */
  note: string | null;
}

export const NO_TEXT_TO_CITE = 'There is no text here to cite.';

export const PDF_PAGE_NOTE =
  'No printed page number could be confirmed, so this cite counts the PDF’s own pages.';

export function citeHint(payload: SelectionPayload | null | undefined): CiteHint {
  if (payload === undefined) return { cite: null, note: null };
  if (payload === null || payload.cite === null) return { cite: null, note: NO_TEXT_TO_CITE };
  const note = payload.cite.basis === 'pdf-page' ? PDF_PAGE_NOTE : null;
  return { cite: payload.cite.formatted, note };
}

/** How much a multi-page Copy will put on the clipboard, shown before it is pressed. */
export function copyHint(payload: SelectionPayload | null | undefined): string | null {
  if (payload === undefined || payload === null || payload.count.pages < 2) return null;
  const { firstPage, lastPage, lines } = payload.count;
  return `PDF pages ${firstPage} to ${lastPage}, ${lines.toLocaleString('en-US')} lines.`;
}

export function readingLine(progress: ReadProgress | null): string {
  if (progress === null || progress.of < 2) return 'Reading the selection';
  return `Reading page ${progress.page} of ${progress.of}`;
}

export const UNREADABLE =
  'This selection could not be read in full, so nothing can be copied. Select it again.';

/**
 * What the menu acts on, fixed at the moment it opens: the selection the
 * viewer is holding, or else a COPY of what the browser has selected. Never
 * the browser's live selection – the cite prefix box takes it the moment it is
 * clicked, and every row of the menu went grey.
 */
export function menuSource(
  explicit: unknown,
  held: DocumentRange | null,
  live: Selection | null
): DocumentRange | SelectedRun[] | unknown {
  if (explicit !== undefined && explicit !== null) return explicit;
  if (held !== null && isDocumentRange(held)) return held;
  return runsFromSelection(live);
}
