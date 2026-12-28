// #seam:document-exits
/**
 * The renderer's half of the "before it leaves" gate. Called by every way out
 * that sends the PDF itself or puts it on paper (`shared/document-exits.ts`),
 * after the redaction-marks gate and before the exit's own call.
 *
 * Main surveys the bytes and keeps the answer (`electron/services/leave-gate.ts`),
 * and refuses the exit if this was skipped. When the survey finds nothing this
 * says nothing: no strip, no delay worth noticing.
 */

import { DO_NOT_ASK_LABEL, printNotice } from '@shared/carried';
import type { LeaveSurvey } from '@shared/carried';
import type { GatedExit } from '@shared/document-exits';
import { useAppStore } from '@renderer/app/store';
import { describeError } from '@renderer/lib/describe-error';
import { CANCELLED, askWithChecklist } from '@renderer/features/organize/document-prompt';
import { askInPanel } from './carry-question';
import type { CarryAnswer } from './carry-question';

const PRINT = 'print';
const REMEMBER = 'remember';

/** Print has no panel: its one line goes in the strip above the page. */
async function askAbovePage(docId: string, survey: LeaveSurvey): Promise<CarryAnswer> {
  const notice = printNotice(survey.items);
  const answer = await askWithChecklist({
    docId,
    message: notice.message,
    details: notice.detail === '' ? [] : [notice.detail],
    checklist: [{ id: REMEMBER, label: DO_NOT_ASK_LABEL, on: false }],
    choices: [
      { id: PRINT, label: 'Print', variant: 'primary' },
      { id: CANCELLED, label: 'Cancel', variant: 'quiet' },
    ],
  });
  return answer.choice === PRINT
    ? { choice: 'go', remember: answer.ticked.includes(REMEMBER) }
    : { choice: 'cancel', remember: false };
}

const ASK: Record<GatedExit, (docId: string, survey: LeaveSurvey) => Promise<CarryAnswer>> = {
  esign: askInPanel,
  print: askAbovePage,
};

async function surveyOf(docId: string, exit: GatedExit): Promise<LeaveSurvey> {
  const store = useAppStore.getState();
  store.setBusy('Checking what this document still carries');
  try {
    return await window.librarius.leave.survey(docId, exit);
  } finally {
    store.setBusy(null);
  }
}

/**
 * True when the document may leave as it stands: it carries nothing worth a
 * word, or the attorney said to send it as it is. A gate that cannot be asked
 * is never taken as permission.
 */
export async function clearedToCarry(docId: string, exit: GatedExit): Promise<boolean> {
  try {
    const survey = await surveyOf(docId, exit);
    if (!survey.ask) return true;
    const answer = await ASK[exit](docId, survey);
    if (answer.choice === 'remove') {
      const tools = await import('@renderer/app/tool-actions');
      tools.removeHiddenInformation();
    }
    if (answer.choice !== 'go') return false;
    await window.librarius.leave.allow(docId, exit, answer.remember);
    return true;
  } catch (error) {
    useAppStore
      .getState()
      .setError(
        `Could not check what this document still carries, so nothing left. ${describeError(error)}`
      );
    return false;
  }
}
