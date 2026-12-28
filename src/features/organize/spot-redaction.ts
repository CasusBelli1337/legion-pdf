/**
 * "Redact this spot": the stronger answer to a passage that could not be
 * checked. The box goes onto the redaction tool's list of marks for the
 * document, exactly as if the attorney had drawn it; nothing is destroyed
 * until Redact is opened and applied, and the notice says so.
 */

import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { PromptSpot } from './document-prompt';

export function markForRedaction(docId: string, spot: PromptSpot): void {
  const redaction = useRedactionStore.getState();
  redaction.forDocument(docId);
  redaction.addMark(spot.page, spot.box);
  useAppStore
    .getState()
    .setNotice(
      `Marked that spot on page ${spot.page} for redaction. Nothing is removed until you open Redact and apply it.`
    );
}
