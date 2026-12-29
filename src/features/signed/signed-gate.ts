/**
 * Asking, once per document, what to do when a change has taken a digital
 * signature out.
 *
 * The main process already guarantees the dangerous half: bytes Legion PDF
 * changed never carry the old signature (electron/services/signed-docs.ts).
 * What is left is the attorney's choice, and it is asked at two doors:
 *
 *   afterSignedChange – right after a change lands (`trackChange`, which both
 *     op runners share). Asked after rather than before, so it is only asked
 *     when the document really changed: pulling pages out of a signed file into
 *     a new one changes nothing and asks nothing. Cancel takes the change back.
 *   signedSaveGate – before a save, for changes that reached the document some
 *     other way (typed form answers, edited text, recognized text).
 *
 * Whichever door asks first is the only one that asks.
 */

import type { SignatureRemoval } from '@shared/signed-pdf';
import { refresh } from '@renderer/app/document-work';
import { useAppStore } from '@renderer/app/store';
import { isPartlyLost } from '@renderer/app/undo-actions';
import { takenBackLine } from './signed-messages';
import type { SignedAsk } from './signed-messages';
import { hasAnswered, markAnswered } from './signed-store';
import type { SignedChoice } from './signed-confirm';

/**
 * Thrown when the attorney answers Cancel and the change is taken back. It is
 * news, not a failure: the op runners show it as a plain footer line, never in
 * the red error slot.
 */
export class ChangeTakenBack extends Error {
  override name = 'ChangeTakenBack';
  constructor(removal: SignatureRemoval) {
    super(takenBackLine(removal));
  }
}

/** No change is made of more steps than the history keeps (electron/services/doc-history.ts). */
const MOST_STEPS = 10;

/**
 * What a change removed, or null when there is nothing to ask about. A status
 * that cannot be read asks nothing: the signature is already out of the changed
 * bytes either way, and the notice above the page says so.
 */
async function removalToAskAbout(docId: string): Promise<SignatureRemoval | null> {
  if (hasAnswered(docId)) return null;
  try {
    return (await window.librarius.file.signatures(docId)).removed;
  } catch {
    return null;
  }
}

async function ask(kind: SignedAsk, removal: SignatureRemoval): Promise<SignedChoice> {
  const host = await import('./signed-confirm-host');
  return host.askAboutSignature(kind, removal);
}

const CANNOT_TAKE_BACK =
  'This document is so large that not every step of that change was kept, so the change is still ' +
  'in it. To keep the signed file as it was, close this document without saving.';

/** Steps back to the history position before the change, then refreshes the tab. */
async function takeBack(docId: string, priorMark: number | undefined): Promise<void> {
  const bridge = window.librarius.file;
  const store = useAppStore.getState();
  if (isPartlyLost(await bridge.undoState(docId), priorMark)) throw new Error(CANNOT_TAKE_BACK);
  for (let count = 0; count < MOST_STEPS; count += 1) {
    const result = await bridge.undo(docId);
    if (!result.applied) break;
    store.noteHistoryEvent({ docId, direction: 'undo', tag: result.tag });
    if (result.undoMark === priorMark) break;
  }
  store.replaceSession(await bridge.read(docId));
}

/** True once the changed document is in a new file and the tab points at it. */
async function saveCopy(docId: string): Promise<boolean> {
  // Not the whole save path, which waits for the very change this question is about. The window
  // reads that change first: marks are only applied to the version main holds.
  await refresh(docId);
  const { redactionGate } = await import('@renderer/app/save-gates');
  if (!(await redactionGate(docId))) return false;
  const saved = await window.librarius.file.saveAs(docId);
  if (saved === null) return false;
  useAppStore.getState().replaceSession(await window.librarius.file.read(docId));
  return true;
}

/**
 * Called by `trackChange` once a change has added a step to the history.
 * Returns when the change stands; throws (after undoing it) when the attorney
 * takes it back, so the caller reports that instead of a receipt.
 */
export async function afterSignedChange(
  docId: string,
  priorMark: number | undefined
): Promise<void> {
  const removal = await removalToAskAbout(docId);
  if (removal === null) return;
  for (;;) {
    const choice = await ask('change', removal);
    if (choice === 'cancel') {
      await takeBack(docId, priorMark);
      throw new ChangeTakenBack(removal);
    }
    // Backing out of the Save As dialog is not an answer: the question stands.
    if (choice === 'copy' && !(await saveCopy(docId))) continue;
    markAnswered(docId);
    return;
  }
}

/** Save As through the whole save flow, once the save that asked has stood down. */
function saveAsInstead(): void {
  setTimeout(() => {
    void import('@renderer/app/document-actions').then((actions) => actions.saveActiveAs());
  }, 0);
}

/**
 * A save gate (src/app/save-gates.ts). False means do not write this save:
 * the attorney cancelled, or chose a copy – which is then saved in its place.
 */
export async function signedSaveGate(docId: string): Promise<boolean> {
  const session = useAppStore.getState().sessions.find((item) => item.id === docId);
  // No file yet: there is no signed file for this save to write over.
  if (session === undefined || session.filePath === null) return true;
  const removal = await removalToAskAbout(docId);
  if (removal === null) return true;
  const choice = await ask('save', removal);
  if (choice === 'cancel') return false;
  markAnswered(docId);
  if (choice === 'anyway') return true;
  saveAsInstead();
  return false;
}
