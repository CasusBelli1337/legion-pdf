/**
 * The exit gate, bound to the real app. Loaded only when a document that
 * carries marks tries to leave (leave-guard.ts), so an ordinary print never
 * pulls the dialog's React tree in.
 *
 * "Apply redactions first" destroys the marks into a NEW document that opens
 * in its own tab, then stops the exit: the document the attorney pressed Print
 * on still holds the text, and the footer says where the redacted one is.
 */

import type { RedactionBox } from '@shared/types';
import { STOPPED_NOTHING_CHANGED } from '@shared/progress';
import { useAppStore } from '@renderer/app/store';
import { destroyFromGate } from './destroy-run';
import { prepareDisclosure } from './disclosure-store';
import { runExitGate } from './exit-consent';
import { exitCopy, REDACTION_NOT_APPLIED_AT_EXIT } from './exit-messages';
import type { ExitKind } from './exit-messages';
import { askAtExit, closeRedactConfirm } from './redact-confirm-host';
import { useRedactionStore } from './redaction-store';

async function applyFirst(docId: string, marks: readonly RedactionBox[], exit: ExitKind) {
  const end = await destroyFromGate(docId, marks);
  const store = useAppStore.getState();
  if (end.kind === 'stopped') {
    store.setNotice(STOPPED_NOTHING_CHANGED);
    return;
  }
  if (end.kind === 'not-applied') {
    store.setError(useRedactionStore.getState().run.error ?? REDACTION_NOT_APPLIED_AT_EXIT);
    return;
  }
  store.setNotice(exitCopy(exit).afterApply, end.redactedId);
}

/** True when the exit may go ahead with the document as it stands. */
export async function exitGateFor(docId: string, exit: ExitKind): Promise<boolean> {
  const state = useRedactionStore.getState();
  const marks = state.docId === docId ? state.marks : [];
  if (marks.length === 0) return true;
  void prepareDisclosure(docId, marks);
  try {
    return await runExitGate({
      marks,
      ask: (count, pages) => askAtExit(count, pages, exit),
      applyFirst: () => applyFirst(docId, marks, exit),
    });
  } finally {
    closeRedactConfirm();
  }
}
