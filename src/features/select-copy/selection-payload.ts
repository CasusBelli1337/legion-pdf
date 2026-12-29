/**
 * What the engine hands back for a selection: the text, the cite, where it
 * sits on each page, and the counts that prove the text is all of it.
 */

import type { PagesRead } from '@renderer/features/page-moves/pages-now';
import type { PdfRect } from '@shared/types';
import type { CiteConfidence } from './cite';
import type { CiteRange } from './contract';
import type { CopyCount } from './copy-check';

/** One page's share of a selection, ready for the stamp and redaction lanes. */
export interface SelectionPage {
  page: number;
  text: string;
  /** One rectangle per LINE, in PDF user space. */
  quads: PdfRect[];
}

export interface SelectionPayload {
  docId: string;
  /**
   * The version the selection was made on; null when its page had not been redrawn
   * since a change, and then it cannot be marked for redaction (`#seam:page-moves`).
   */
  readOn: PagesRead | null;
  text: string;
  cite: CiteRange | null;
  citeConfidence: CiteConfidence;
  /** Empty when `marksWithheld`. */
  pages: SelectionPage[];
  /** What the text was checked against: the pages spanned and the lines read. */
  count: CopyCount;
  /** True when the selection spans too many pages to highlight, comment on or redact. */
  marksWithheld: boolean;
  /**
   * Pages whose selected words could not be placed (vertical writing): they
   * are in `text` and missing from `pages`. A mark over the selection would
   * silently leave them out, so marking is refused while this is not empty.
   */
  unmarkedPages: number[];
  /** Pages that could not be checked for text nobody can see: nothing on them is copied. */
  uncheckedPages: number[];
}

/** "Page 212 of 500" while a long selection is read: its place in the selection, not in the file. */
export interface ReadProgress {
  page: number;
  of: number;
}

export type OnReadProgress = (progress: ReadProgress) => void;

/** A selection's text, proved whole against the pages it came from. */
export interface CopiedText extends CopyCount {
  text: string;
}

/**
 * Highlight, Comment and Redact place a mark on every selected line, which
 * means walking each page's drawing. Past this many pages nobody means to mark
 * the selection, and the walk is not worth making an attorney wait for.
 */
export const MARKUP_PAGE_LIMIT = 25;

/** A long read lets the window breathe (and the progress line paint) this often. */
export const PAGES_PER_BREATH = 16;
