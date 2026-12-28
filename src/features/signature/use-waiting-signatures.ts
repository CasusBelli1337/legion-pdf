/** Mounts the waiting signatures over the document in front, unless the signature panel draws them. */

import { createElement, useMemo } from 'react';
import { useViewerApi } from '@renderer/components/viewer';
import type { PageOverlayRenderer } from '@renderer/components/viewer';
import { useAppStore } from '@renderer/app/store';
import { useIsOverlayOwned } from '@renderer/features/stamps/overlay-owner';
import { useMarkOverlay } from '@renderer/features/stamps/use-mark-overlay';
import { useLivePlacements, type LivePlacement } from './placement-store';
import { SIGNATURE_OVERLAY_ID } from './signature-overlay';
import { WaitingSignatures } from './waiting-signatures';

const WAITING_OVERLAY_ID = 'signature-placements-waiting';

/** What to draw for these placements, or null when their panel is drawing them. */
export function waitingSignatures(
  isPanelDrawing: boolean,
  placements: readonly LivePlacement[]
): PageOverlayRenderer | null {
  if (isPanelDrawing || placements.length === 0) return null;
  return (context) => createElement(WaitingSignatures, { context, placements });
}

export function useWaitingSignatures(): void {
  const placements = useLivePlacements(useAppStore((state) => state.activeId));
  const isPanelDrawing = useIsOverlayOwned(SIGNATURE_OVERLAY_ID);
  const render = useMemo(
    () => waitingSignatures(isPanelDrawing, placements),
    [isPanelDrawing, placements]
  );
  useMarkOverlay(useViewerApi(), WAITING_OVERLAY_ID, render);
}
