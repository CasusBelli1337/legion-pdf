/**
 * What Ctrl+C should do, decided from where the selection is.
 *
 * Three answers. Leave it alone: the copy is from a panel or a text box.
 * Upgrade: every selected word is on screen, so the browser's own copy runs
 * first and the cleaned text replaces it a moment later – if cleaning fails,
 * the attorney still has the whole passage. Read the file: the selection runs
 * past the pages on screen, the browser's copy would be PART of it, so that
 * copy is stopped and nothing reaches the clipboard until the whole text has
 * been read and counted.
 */

import { describeError } from '../../lib/describe-error';
import { coversRange } from '../../lib/document-range';
import type { DocumentRange } from '../../lib/document-range';

export type CopyPlan = 'leave' | 'upgrade' | 'read-file';

export interface CopySituation {
  /** The selection the viewer is holding for this document. */
  held: DocumentRange | null;
  /** What the browser's selection covers of the pages on screen. */
  onScreen: DocumentRange | null;
  /** True when the browser's selection lies wholly inside the page run. */
  inPages: boolean;
  /** True when the browser has text selected somewhere outside the page run. */
  elsewhere: boolean;
  /** True when the copy was made from a text box. */
  fromTextBox: boolean;
}

export function copyPlan(situation: CopySituation): CopyPlan {
  const { held, onScreen, inPages, elsewhere, fromTextBox } = situation;
  if (fromTextBox || elsewhere) return 'leave';
  if (held === null) return inPages ? 'upgrade' : 'leave';
  return inPages && coversRange(onScreen, held) ? 'upgrade' : 'read-file';
}

interface Counted {
  pages: number;
  firstPage: number;
  lastPage: number;
  lines: number;
  pagesWithoutText: readonly number[];
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

/** The footer line once a long copy has landed: what was copied, by count. */
export function copyReceipt(copied: Counted): string {
  const where =
    copied.pages === 1
      ? `page ${copied.firstPage}`
      : `pages ${copied.firstPage} to ${copied.lastPage}`;
  const blank = copied.pagesWithoutText.length;
  const note = blank === 0 ? '' : ` ${plural(blank, 'page')} had no text to copy.`;
  return `Copied ${where}: ${plural(copied.lines, 'line')}.${note}`;
}

/** Progress is only worth a footer line once the copy is long enough to notice. */
export const PROGRESS_FROM_PAGES = 12;

export function copyProgress(page: number, of: number): string | null {
  return of < PROGRESS_FROM_PAGES ? null : `Copying page ${page} of ${of}`;
}

/** Why a copy was refused, always saying first that the clipboard was not touched. */
export function copyFailure(error: unknown): string {
  const sentence = describeError(error);
  return /nothing was copied/i.test(sentence) ? sentence : `Nothing was copied. ${sentence}`;
}
