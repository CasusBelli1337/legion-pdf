/**
 * "Apply" from wherever the attorney presses it – the panel's button or the
 * banner above the page – through the one consent path: the check for where
 * else the terms live, the destroy dialog, then the run. Nothing here
 * duplicates the panel; the panel calls this too.
 */

import { whenSettled } from '@renderer/app/document-work';
import { reportError } from '@renderer/app/report-error';
import { writeTypedAnswers } from '@renderer/features/forms/save-filling';
import { applyRedaction } from './apply-redaction';
import { keepQuotingComments, prepareDisclosure } from './disclosure-store';
import { markedVersionOf } from './marked-version';
import { askToDestroy } from './redact-confirm-host';
import { withDestroyConsent } from './redact-consent';
import { useRedactionStore, verifyStringsOf } from './redaction-store';

/** True when the attorney confirmed and the run was started. */
export async function confirmAndApply(docId: string): Promise<boolean> {
  await whenSettled(docId, 'redacting');
  const drawn = markedVersionOf(docId).marks.length;
  if (drawn === 0) return false;
  // Answers typed into a form but not saved yet go into the file first: the
  // redacted copy is built from the file, and the check for where else a
  // marked term lives must see what the attorney typed.
  try {
    await writeTypedAnswers(docId);
  } catch (error) {
    reportError('Could not start redaction:', error, docId);
    return false;
  }
  const { marks, revision } = markedVersionOf(docId);
  // An answer written under a mark cleared it, and the strip above the page says so: a
  // copy made now would leave readable what the attorney had marked.
  if (marks.length < drawn) return false;
  void prepareDisclosure(docId, marks);
  return withDestroyConsent(marks, askToDestroy, () => {
    void applyRedaction(docId, {
      boxes: [...marks],
      revision,
      verifyStrings: verifyStringsOf(marks),
      reOcr: useRedactionStore.getState().reOcr,
      keepQuotingComments: keepQuotingComments(),
    });
  });
}
