/**
 * Whether a stamping panel's dashed preview is on the page.
 *
 * It stands down once the ink lands: a preview drawn over the real stamp reads
 * as "not applied yet", and where the two do not line up to the pixel (page
 * numbers, watermarks) one mark looks like two. It comes back on any edit, and
 * when Undo or Redo moves this document — the page no longer shows what the
 * panel last applied, so it shows what Apply would do again.
 */

import { useEffect, useState } from 'react';
import { useAppStore } from '@renderer/app/store';

export function usePreviewShown(docId: string): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(true);
  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        const step = state.lastHistoryEvent;
        if (step !== previous.lastHistoryEvent && step?.docId === docId) setShown(true);
      }),
    [docId]
  );
  return [shown, setShown];
}
