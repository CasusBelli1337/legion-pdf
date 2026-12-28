/**
 * What an export asks before it starts: the redaction marks first (an export
 * is a way out of the app), then, when the pages to export are many, the
 * one-sentence heads-up that it will take a while.
 */

import { commitFormValuesFor } from '@renderer/features/forms/save-filling';
import { LONG_JOBS, clearedForLongJob } from '@renderer/features/organize/long-job';
import { clearedToLeave } from '@renderer/features/redact/leave-guard';

/** True to start an export of `pageCount` pages. */
export async function clearedToStart(docId: string, pageCount: number): Promise<boolean> {
  if (!(await clearedToLeave(docId, 'export'))) return false;
  if (!(await clearedForLongJob(docId, pageCount, LONG_JOBS.export))) return false;
  // An export is made from the bytes, and typed answers are not in them yet.
  return commitFormValuesFor(docId, 'nothing was exported');
}
