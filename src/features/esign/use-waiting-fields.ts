/** Mounts the waiting e-signature fields over the document in front, unless their panel draws them. */

import { createElement, useMemo } from 'react';
import { useViewerApi } from '@renderer/components/viewer';
import type { PageOverlayRenderer } from '@renderer/components/viewer';
import { useAppStore } from '@renderer/app/store';
import { useIsOverlayOwned } from '@renderer/features/stamps/overlay-owner';
import { useMarkOverlay } from '@renderer/features/stamps/use-mark-overlay';
import { ESIGN_OVERLAY_ID } from './field-overlay';
import { useEsignFields, useEsignSigners } from './request-store';
import type { RequestField, RequestSigner } from './request-store';
import { WaitingFields } from './waiting-fields';

const WAITING_OVERLAY_ID = 'esign-fields-waiting';

/** What to draw for these fields, or null when their panel is drawing them. */
export function waitingFields(
  isPanelDrawing: boolean,
  signers: readonly RequestSigner[],
  fields: readonly RequestField[]
): PageOverlayRenderer | null {
  if (isPanelDrawing || fields.length === 0) return null;
  return (context) => createElement(WaitingFields, { context, signers, fields });
}

export function useWaitingFields(): void {
  const activeId = useAppStore((state) => state.activeId);
  const signers = useEsignSigners(activeId);
  const fields = useEsignFields(activeId);
  const isPanelDrawing = useIsOverlayOwned(ESIGN_OVERLAY_ID);
  const render = useMemo(
    () => waitingFields(isPanelDrawing, signers, fields),
    [fields, isPanelDrawing, signers]
  );
  useMarkOverlay(useViewerApi(), WAITING_OVERLAY_ID, render);
}
