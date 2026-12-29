/**
 * Destroying the marks from a gate (Save, Print, Export, Send…), with the
 * gate's dialog turned into the progress readout while the pages are rebuilt –
 * the redaction panel may not be open, and a gate that looks frozen for a
 * minute is how an app gets killed mid-run.
 *
 * Resolves with how the run ended: the REDACTED document's id (already open in
 * its own tab), a stop before anything ran, or not applied – the reason for
 * that is on the run in the store.
 */

import type { ProgressEvent } from '@shared/types';
import { longJobWarning } from '@shared/size-limits';
import { LONG_JOBS, pageCountOf } from '@renderer/features/organize/long-job';
import { applyRedaction } from './apply-redaction';
import type { RunEnd } from './apply-redaction';
import { keepQuotingComments } from './disclosure-store';
import type { MarkedVersion } from './marked-version';
import { closeRedactConfirm, reportRedactProgress } from './redact-confirm-host';
import { useRedactionStore, verifyStringsOf } from './redaction-store';

function streamProgressToDialog(docId: string): () => void {
  reportRedactProgress(null);
  return window.librarius.onProgress('redact:progress', (event: ProgressEvent) => {
    if (event.docId === docId) reportRedactProgress(event);
  });
}

export async function destroyFromGate(
  docId: string,
  { marks, revision }: MarkedVersion
): Promise<RunEnd> {
  const request = {
    boxes: [...marks],
    revision,
    verifyStrings: verifyStringsOf(marks),
    reOcr: useRedactionStore.getState().reOcr,
    keepQuotingComments: keepQuotingComments(),
  };
  // A long document's heads-up is asked in the strip above the page, which the
  // answered dialog would cover: then it goes first, and the readout comes back
  // on its own once the run starts.
  if (longJobWarning(pageCountOf(docId), LONG_JOBS.redaction) !== null) closeRedactConfirm();
  let stopProgress = (): void => undefined;
  try {
    return await applyRedaction(docId, request, () => {
      stopProgress = streamProgressToDialog(docId);
    });
  } finally {
    stopProgress();
    // Closed before anything else asks a question, so the redacted tab is on
    // screen behind whatever comes next.
    closeRedactConfirm();
  }
}
