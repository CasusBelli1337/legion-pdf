/**
 * #seam:long-job-gate for Centurion. Its stamp tools run in the main process
 * the moment an approval reaches it, and main cannot ask in the strip, so the
 * heads-up comes here, in the renderer, before the approval is sent: on a long
 * document the attorney sees the page count above the page and can still
 * cancel, exactly as when the same job is started from its own panel.
 */

import { validateToolCall } from '@shared/centurion-tools';
import type { CenturionToolName } from '@shared/centurion-tools';
import { LONG_JOBS, clearedForLongJob, pageCountOf } from '@renderer/features/organize/long-job';
import type { LongJob } from '@renderer/features/organize/long-job';

/**
 * Centurion's tools that work through every page they are given, by the job
 * their heads-up names. long-job-gate.test.ts fails a whole-document engine
 * call in the executor whose tool is not listed here.
 */
export const CENTURION_LONG_JOBS: Partial<Record<CenturionToolName, LongJob>> = {
  applyBates: LONG_JOBS.bates,
  applyWatermark: LONG_JOBS.watermark,
  applyPageNumbers: LONG_JOBS.pageNumbers,
};

/** The pages the call will go through: the ones it names, else every page of the document. */
function pagesGoneThrough(name: CenturionToolName, input: unknown, docId: string): number {
  try {
    const { input: checked } = validateToolCall(name, input);
    const named = 'pages' in checked ? checked.pages : undefined;
    return named?.length ?? pageCountOf(docId);
  } catch {
    // Main refuses a malformed call itself; the heads-up only needs a size.
    return pageCountOf(docId);
  }
}

/** True to send the approval: at once for a short job or any other tool, else once the attorney goes on. */
export async function clearedToApprove(
  card: { name: CenturionToolName; input: unknown },
  docId: string | null
): Promise<boolean> {
  const job = CENTURION_LONG_JOBS[card.name];
  if (job === undefined || docId === null) return true;
  return clearedForLongJob(docId, pagesGoneThrough(card.name, card.input, docId), job);
}
