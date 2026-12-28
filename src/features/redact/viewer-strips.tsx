/**
 * The strips that can sit above the document: the pending-redaction banner and
 * a document prompt (Remove hidden information's question and receipt). Both
 * are part of the document column, so they push the page down and never cover
 * it. The waiting work of every tool is kept on the page from here too. Mounted
 * once, in the viewer slot.
 */

import { DocumentPromptStrip } from '@renderer/features/organize/document-prompt-strip';
import { PageMoveStrip } from '@renderer/features/page-moves/page-move-strip';
import { useWaitingFields } from '@renderer/features/esign/use-waiting-fields';
import { useWaitingSignatures } from '@renderer/features/signature/use-waiting-signatures';
import { RedactionBanner } from './redaction-banner';
import { usePendingMarks } from './use-pending-marks';

export function ViewerStrips() {
  usePendingMarks();
  useWaitingSignatures();
  useWaitingFields();
  return (
    <>
      <RedactionBanner />
      <PageMoveStrip />
      <DocumentPromptStrip />
    </>
  );
}
