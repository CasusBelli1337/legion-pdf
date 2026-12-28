/**
 * Keeps waiting marks on the page when the Redact panel is not open. The panel
 * draws them itself, with the handles that move them; shut, it took them off
 * the page while the banner above went on counting them.
 */

import { createElement, useMemo } from 'react';
import type { RedactionBox } from '@shared/types';
import { useViewerApi } from '@renderer/components/viewer';
import type { PageOverlayRenderer } from '@renderer/components/viewer';
import { useAppStore } from '@renderer/app/store';
import { useMarkOverlay } from '@renderer/features/stamps/use-mark-overlay';
import { PendingMarks } from './mark-overlay';
import { useRedactionStore } from './redaction-store';

const PENDING_OVERLAY_ID = 'redaction-marks-waiting';
const NONE: readonly RedactionBox[] = [];

interface Situation {
  activeId: string | null;
  activeToolId: string | null;
  markedDocId: string | null;
  marks: readonly RedactionBox[];
}

/** The marks to draw here: this document's, unless the panel is drawing them. */
export function waitingMarks(now: Situation): readonly RedactionBox[] {
  if (now.activeToolId === 'redact' || now.markedDocId !== now.activeId) return NONE;
  return now.marks;
}

export function usePendingMarks(): void {
  const activeId = useAppStore((state) => state.activeId);
  const activeToolId = useAppStore((state) => state.activeToolId);
  const markedDocId = useRedactionStore((state) => state.docId);
  const marks = useRedactionStore((state) => state.marks);
  const waiting = waitingMarks({ activeId, activeToolId, markedDocId, marks });
  const render = useMemo<PageOverlayRenderer | null>(
    () =>
      waiting.length === 0
        ? null
        : (context) => createElement(PendingMarks, { context, marks: waiting }),
    [waiting]
  );
  useMarkOverlay(useViewerApi(), PENDING_OVERLAY_ID, render);
}
