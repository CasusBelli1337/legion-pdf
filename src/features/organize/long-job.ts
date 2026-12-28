/**
 * The heads-up before a job that runs over every page of a big document: one
 * sentence with the page count in the strip above the page, and the attorney
 * goes on or cancels. A strip rather than a dialog, so the page stays in view.
 * Below the threshold (shared/size-limits.ts) it asks nothing and costs nothing.
 */

import { useAppStore } from '@renderer/app/store';
import { longJobWarning } from '@shared/size-limits';
import { CANCELLED, askInStrip } from './document-prompt';

const GO_ON = 'go-on';

/**
 * #seam:long-job-gate – every job that works through a whole document, by the
 * words its heads-up opens with. Config over code: a new whole-document job is
 * a row here, and its start point calls `clearedForLongJob` with that row;
 * long-job-gate.test.ts fails a listed job whose start does not.
 */
export const LONG_JOBS = {
  export: 'The export',
  hiddenInfo: 'Remove hidden information',
  ocr: 'Recognizing text',
  bates: 'Bates numbering',
  redaction: 'Applying the redactions',
  pageNumbers: 'Adding page numbers',
  watermark: 'Applying the watermark',
  flatten: 'Flattening markups and form fields',
} as const;

/** One of the whole-document jobs, by the words its heads-up opens with. */
export type LongJob = (typeof LONG_JOBS)[keyof typeof LONG_JOBS];

/** The page count of an open document, as the store last heard it; 0 when it is not open. */
export function pageCountOf(docId: string): number {
  return useAppStore.getState().sessions.find((session) => session.id === docId)?.pageCount ?? 0;
}

/**
 * True to start `job` over `pageCount` pages (the pages it will really go
 * through): at once when it is small, else once the attorney says go on.
 */
export async function clearedForLongJob(
  docId: string,
  pageCount: number,
  job: LongJob
): Promise<boolean> {
  const warning = longJobWarning(pageCount, job);
  if (warning === null) return true;
  const choice = await askInStrip({
    docId,
    message: warning,
    details: [],
    choices: [
      { id: GO_ON, label: 'Go on', variant: 'primary' },
      { id: CANCELLED, label: 'Cancel', variant: 'quiet' },
    ],
  });
  return choice === GO_ON;
}
