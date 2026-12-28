/**
 * "Apply" from wherever the attorney presses it – the panel's button or the
 * banner above the page – through the one consent path: the check for where
 * else the terms live, the destroy dialog, then the run. Nothing here
 * duplicates the panel; the panel calls this too.
 */

import { whenSettled } from '@renderer/app/document-work';
import { writeTypedAnswers } from '@renderer/features/forms/save-filling';
import { applyRedaction } from './apply-redaction';
import { keepQuotingComments, prepareDisclosure } from './disclosure-store';
import { askToDestroy } from './redact-confirm-host';
import { withDestroyConsent } from './redact-consent';
import { useRedactionStore, verifyStringsOf } from './redaction-store';

/** True when the attorney confirmed and the run was started. */
export async function confirmAndApply(docId: string): Promise<boolean> {
  await whenSettled(docId, 'redacting');
  const { docId: markedDocId, marks, reOcr } = useRedactionStore.getState();
  if (markedDocId !== docId || marks.length === 0) return false;
  // Answers typed into a form but not saved yet go into the file first: the
  // redacted copy is built from the file, and the check for where else a
  // marked term lives must see what the attorney typed.
  await writeTypedAnswers(docId);
  void prepareDisclosure(docId, marks);
  return withDestroyConsent(marks, askToDestroy, () => {
    void applyRedaction(docId, {
      boxes: marks,
      verifyStrings: verifyStringsOf(marks),
      reOcr,
      keepQuotingComments: keepQuotingComments(),
    });
  });
}
