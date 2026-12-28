/**
 * How a long job shows movement before its first page and after its last.
 * A Bates run on 4,000 pages spends a second reading the file before page 1
 * and seconds writing, checking and handing it back after page 4,000; a bar
 * that only counts pages says "Starting" and then sits full and still. Every
 * page-by-page op therefore opens and closes with a named phase with no count,
 * which the panels draw as a moving bar with no number.
 */

import type { ProgressEvent } from './types';

/** What the app is doing before the first page is touched. */
export const READING_PHASE = 'Reading the document…';
/** What the app is doing once the pages are done. */
export const WRITING_PHASE = 'Writing the file…';

/** A phase with no page count (`total` 0): the bar moves, and no number is shown. */
export function phaseOnly(docId: string | null, phase: string): ProgressEvent {
  return { docId, phase, current: 0, total: 0 };
}

/** Share done, 0 to 100 – or null for a phase with no count. */
export function progressPercent(event: ProgressEvent | null): number | null {
  if (event === null) return 0;
  if (event.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((event.current / event.total) * 100)));
}

/**
 * A page reporter for an op that is starting now: it says "Reading the
 * document…" at once, counts the pages under `phase`, and after the last one
 * moves on to "Writing the file…" by itself – one place for every op that
 * counts pages.
 */
export function pagesThenWriting(
  emit: (event: ProgressEvent) => void,
  docId: string | null,
  phase: string
): (current: number, total: number) => void {
  emit(phaseOnly(docId, READING_PHASE));
  return (current, total) => {
    emit({ docId, phase, current, total });
    if (total > 0 && current >= total) emit(phaseOnly(docId, WRITING_PHASE));
  };
}

/**
 * What a job ends with when the attorney stopped it before it changed anything:
 * Cancel on a running look for hidden information, or on the heads-up before
 * a long redaction. A stop is not a failure, so it never reads like one.
 */
export const STOPPED_NOTHING_CHANGED = 'Stopped – nothing was changed.';
