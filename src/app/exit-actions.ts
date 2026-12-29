/**
 * Leaving with work open – closing a tab, quitting, closing the window, and the
 * updater's "Save all and restart". The renderer's half of shared/exit-work.ts.
 *
 * Main owns quit and window close but cannot see what lives here – redaction
 * marks, typed form answers, live signatures – so it asks over
 * `app:exitRequest`, and has each document saved through the same gates File >
 * Save runs (save-gates.ts). That is how a marked document gets the redaction
 * question on the way out instead of being written, or dropped, without it.
 * The updater's restart takes the same steps from here, in the same order.
 */

import { marksFirst, settleInOrder } from '@shared/exit-work';
import { countMarks } from '@shared/redaction-count';
import type { ExitAnswer, ExitStep, RendererWork, UnsavedWork } from '@shared/exit-work';
import type { DocumentSession } from '@shared/types';
// Imported from the modules rather than the feature barrels so leaving never
// pulls a tool panel's React tree in behind it.
import { hasPendingFormEdits } from '../features/forms/form-store';
import { requireWrittenAnswers } from '../features/forms/save-filling';
import type { Departure } from '../features/redact/exit-messages';
import { marksOf, useRedactionStore } from '../features/redact/redaction-store';
import { hasLiveSignatures } from '../features/signature/save-flattening';
import { describeError } from '@renderer/lib/describe-error';
import { isBeingChanged } from './document-work';
import { reportError } from './report-error';
import { readyToSave } from './save-gates';
import { useAppStore } from './store';

/** Marks waiting on a document, counted the way the Redact panel counts them. */
function pendingMarksOn(docId: string): number {
  return countMarks(marksOf(useRedactionStore.getState(), docId));
}

/** What one tab holds beyond its bytes. `edits` here is only what main cannot see. */
export function rendererWorkOf(docId: string): RendererWork {
  return {
    docId,
    edits: isBeingChanged(docId) || hasPendingFormEdits(docId) || hasLiveSignatures(docId),
    pendingMarks: pendingMarksOn(docId),
  };
}

/** Everything one tab has not got on disk, dirty bytes included. */
export function unsavedWorkOf(session: Pick<DocumentSession, 'id' | 'dirty'>): UnsavedWork {
  const { edits, pendingMarks } = rendererWorkOf(session.id);
  return { edits: session.dirty || edits, pendingMarks };
}

/**
 * Edits that are not in the file on disk. Typed form answers, live signatures
 * and redaction marks are unsaved work the dirty flag cannot see: they live in
 * the renderer, so the main-process byte store is still clean. Without them a
 * filled-but-unsaved court form, a signed tab, or one carrying marks the
 * attorney spent an afternoon drawing, would close (or be restarted over by the
 * updater, src/features/update) silently.
 */
export function hasUnsavedWork(session: Pick<DocumentSession, 'id' | 'dirty'>): boolean {
  const work = unsavedWorkOf(session);
  return work.edits || work.pendingMarks > 0;
}

/**
 * File > Save for a document on its way out, gates and all. True once the work
 * is on disk. False means do not leave: the attorney backed out of a question
 * or of Save As, a gate held the save – "Apply redactions now" saves the
 * redacted COPY and leaves this document open and unwritten – or the write
 * failed, which the footer says.
 */
export async function saveForExit(docId: string, leaving: Departure): Promise<boolean> {
  const session = useAppStore.getState().sessions.find((item) => item.id === docId);
  // Closed in the meantime: nothing of it is left to lose.
  if (session === undefined) return true;
  if (!(await readyToSave(docId, leaving))) return false;
  const store = useAppStore.getState();
  store.setBusy('Saving');
  try {
    requireWrittenAnswers(docId);
    if (session.filePath === null) {
      if ((await window.librarius.file.saveAs(docId)) === null) return false;
    } else {
      await window.librarius.file.save(docId);
    }
    // Closing would discard anything typed while the save itself was in progress.
    requireWrittenAnswers(docId);
    return true;
  } catch (error) {
    reportError('Could not save:', error);
    return false;
  } finally {
    store.setBusy(null);
  }
}

/**
 * One document of a quit or a restart, brought to the front first so every
 * question that follows is about the page on screen.
 */
async function settleOne(docId: string, leaving: Departure): Promise<boolean> {
  useAppStore.getState().setActive(docId);
  if (!(await saveForExit(docId, leaving))) return false;
  try {
    // The exit can still stop at a later document; this tab must not go on
    // claiming changes that are on disk now.
    useAppStore.getState().replaceSession(await window.librarius.file.read(docId));
  } catch {
    // The save landed. A tab still showing its unsaved dot loses nothing.
  }
  return true;
}

/**
 * The updater's "Save all and restart": every tab with unsaved work, the marked
 * one first, each through File > Save. The first that does not land stops the
 * rest, and the restart with them.
 */
export async function saveAllForExit(): Promise<boolean> {
  const unsaved = useAppStore
    .getState()
    .sessions.filter(hasUnsavedWork)
    .map((session) => ({ id: session.id, pendingMarks: pendingMarksOn(session.id) }));
  return settleInOrder(marksFirst(unsaved), (document) => settleOne(document.id, 'restart'));
}

/** Every open tab and what it holds beyond its bytes: main's question before a quit. */
export function rendererInventory(): RendererWork[] {
  return useAppStore.getState().sessions.map((session) => rendererWorkOf(session.id));
}

async function answer(step: ExitStep): Promise<ExitAnswer> {
  if (step.kind === 'inventory') return { kind: 'inventory', documents: rendererInventory() };
  return { kind: 'save', saved: await settleOne(step.docId, 'quit') };
}

/**
 * window.close() from the page would close the window without the question the
 * X and Quit ask: it never raises the window's 'close' event. Sent to main
 * instead, it closes the window the guarded way.
 */
function routeCloseThroughGuard(): () => void {
  const original = window.close;
  window.close = () => window.librarius.app.closeWindow();
  return () => {
    window.close = original;
  };
}

/** Answers main's questions on the way out. Registered once, by the shell. */
export function registerExitResponder(): () => void {
  const stop = window.librarius.app.onExitRequest(({ requestId, step }) => {
    void answer(step)
      .catch((error: unknown): ExitAnswer => ({ kind: 'failed', message: describeError(error) }))
      .then((reply) => window.librarius.app.answerExit({ ...reply, requestId }));
  });
  const restoreClose = routeCloseThroughGuard();
  return () => {
    stop();
    restoreClose();
  };
}
