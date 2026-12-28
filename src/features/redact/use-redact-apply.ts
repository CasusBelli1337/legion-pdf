/**
 * The panel's view of a redaction run: the run state to draw and the progress
 * stream to feed it. Runs are started by confirm-apply.ts (the panel and the
 * banner) and the gates, never from here.
 *
 * Run state lives in the store, not here: applying opens the redacted document
 * in a new tab and makes it active, and a receipt held in this component's
 * state would be discarded at that exact moment.
 */

import { useEffect } from 'react';
import type { ProgressEvent } from '@shared/types';
import { useRedactionStore } from './redaction-store';
import type { RedactionRun } from './redaction-store';

export interface RedactApplyController {
  state: RedactionRun;
  reset(): void;
}

/** Progress belongs to the run, not to whichever tab happens to be in front. */
function useProgressStream(): void {
  const noteProgress = useRedactionStore((store) => store.noteProgress);

  useEffect(() => {
    return window.librarius.onProgress('redact:progress', (event: ProgressEvent) => {
      const { run } = useRedactionStore.getState();
      if (event.docId === run.sourceDocId) noteProgress(event);
    });
  }, [noteProgress]);
}

export function useRedactApply(): RedactApplyController {
  const run = useRedactionStore((store) => store.run);
  const resetRun = useRedactionStore((store) => store.resetRun);
  useProgressStream();
  return { state: run, reset: resetRun };
}
