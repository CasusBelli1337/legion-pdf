/**
 * "Redact this spot": the stronger answer to a passage that could not be
 * checked. The box goes onto the redaction tool's list of marks for the
 * document, exactly as if the attorney had drawn it; nothing is destroyed
 * until Redact is opened and applied, and the notice says so.
 */

import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { PagesRead } from '@renderer/features/page-moves/pages-now';
import type { PromptSpot } from './document-prompt';

const SPOT_MOVED =
  'The document changed since that spot was found, so it was not marked. Open Redact and draw a box over it.';

/** `readOn` is the version the spot was found on (`DocumentPrompt.spotsReadOn`). */
export function markForRedaction(
  docId: string,
  spot: PromptSpot,
  readOn: PagesRead | undefined
): void {
  const redaction = useRedactionStore.getState();
  redaction.forDocument(docId);
  if (readOn === undefined || !redaction.addMark(spot.page, spot.box, readOn)) {
    useAppStore.getState().setNotice(SPOT_MOVED);
    return;
  }
  useAppStore
    .getState()
    .setNotice(
      `Marked that spot on page ${spot.page} for redaction. Nothing is removed until you open Redact and apply it.`
    );
}
