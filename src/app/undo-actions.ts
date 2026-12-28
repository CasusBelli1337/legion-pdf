/**
 * Undo/Redo for the DOCUMENT — the owner's ask: a way back from any change to
 * the PDF, whatever made it (Bates, watermark, rotate, delete pages, OCR).
 *
 * The history itself is main-process state: it wraps the doc store's bytes, so
 * every op is covered without each op knowing about undo. Here we step it and
 * then do exactly what every other op does when it finishes — re-read the
 * document and swap the session in, which is what re-renders the viewer.
 */

import { keyLabel } from '@shared/platform';
import type { UndoResult, UndoState } from '@shared/types';
import { describeFailure } from '@renderer/lib/describe-error';
import { whileChanging } from './document-work';
import { useAppStore } from './store';

type Step = 'undo' | 'redo';

/** What the controls show before any document has been asked about. */
export const NO_HISTORY: UndoState = { canUndo: false, canRedo: false };

const BUSY: Record<Step, string> = {
  undo: 'Undoing the last change',
  redo: 'Redoing that change',
};

const DONE: Record<Step, string> = {
  undo: 'Change undone.',
  redo: 'Change redone.',
};

const NOTHING: Record<Step, string> = {
  undo: 'There is nothing left to undo.',
  redo: 'There is nothing to redo.',
};

/** Why there is no way further back, when the document's size is the reason. */
export const TOO_LARGE_TO_UNDO =
  'This document is so large that only the latest changes can be undone.';

const FAILED: Record<Step, string> = {
  undo: 'Could not undo that change:',
  redo: 'Could not redo that change:',
};

const TEXT_ENTRY_TAGS = new Set(['INPUT', 'TEXTAREA']);

/**
 * Ctrl+Z inside a text box still means "undo what I just typed". The Edit-menu
 * accelerator fires whatever has focus, so the keystroke is handed back to the
 * focused field and the document is left alone. Clicking the toolbar button
 * moves focus to the button, so that path is never intercepted.
 */
function typingWasSteppedInstead(step: Step): boolean {
  const element = globalThis.document?.activeElement ?? null;
  if (element === null) return false;
  const isTextEntry =
    TEXT_ENTRY_TAGS.has(element.tagName) || element.getAttribute('contenteditable') === 'true';
  if (!isTextEntry) return false;
  globalThis.document.execCommand(step);
  return true;
}

/** Undo can take away the page the viewer is parked on. */
function keepPageInRange(pageCount: number): void {
  const store = useAppStore.getState();
  if (store.currentPage > pageCount) store.setCurrentPage(pageCount);
}

/**
 * The document is back where it was; anything a lane put on screen ALONGSIDE
 * that change has to follow it. The broadcast carries the op tag the store
 * returned, so a panel can roll its own state back without guessing what moved.
 * It fires once per step that actually applied — a no-op moved nothing.
 */
async function settle(step: Step, docId: string, results: readonly UndoResult[]): Promise<void> {
  const store = useAppStore.getState();
  const applied = results.filter((result) => result.applied);
  if (applied.length === 0) {
    // The end of the history is a no-op, not a failure: say so and stop.
    const isCutShort = step === 'undo' && results.some((result) => result.lostMark !== undefined);
    store.setNotice(isCutShort ? TOO_LARGE_TO_UNDO : NOTHING[step]);
    return;
  }
  const session = await window.librarius.file.read(docId);
  store.replaceSession(session);
  keepPageInRange(session.pageCount);
  for (const result of applied) store.noteHistoryEvent({ docId, direction: step, tag: result.tag });
  store.setNotice(DONE[step]);
}

/** Guards the toolbar button, the Edit menu, the accelerator and the footer link against each other. */
let stepIsRunning = false;

async function runSteps(
  step: Step,
  docId: string,
  work: () => Promise<UndoResult[]>
): Promise<void> {
  const store = useAppStore.getState();
  stepIsRunning = true;
  store.setError(null);
  try {
    await whileChanging(docId, BUSY[step], async () => {
      store.setBusy(BUSY[step]);
      await settle(step, docId, await work());
    });
  } catch (error) {
    store.setError(describeFailure(FAILED[step], error));
  } finally {
    stepIsRunning = false;
    store.setBusy(null);
  }
}

async function stepHistory(step: Step): Promise<void> {
  const docId = useAppStore.getState().activeId;
  if (docId === null || stepIsRunning) return;
  if (typingWasSteppedInstead(step)) return;
  const bridge = window.librarius.file;
  await runSteps(step, docId, async () => [
    step === 'undo' ? await bridge.undo(docId) : await bridge.redo(docId),
  ]);
}

/** No change is made of more steps than the history keeps (electron/services/doc-history.ts). */
const MOST_STEPS = 10;

const NOT_LATEST = `other changes have been made since. Use Undo on the toolbar (${keyLabel('Ctrl+Z')}) to step back one at a time.`;

/**
 * True when a step of the change made after `priorMark` was let go for its
 * size: stepping back would leave the change half made.
 */
export function isPartlyLost(state: UndoState, priorMark: number | undefined): boolean {
  return state.lostMark !== undefined && state.lostMark > (priorMark ?? 0);
}

const PARTLY_LOST =
  'this document is so large that not every step of the change was kept. Use Undo on the toolbar ' +
  `(${keyLabel('Ctrl+Z')}) to go back as far as possible.`;

/**
 * Steps back over exactly one change: from the step `mark` names down to the
 * step that was on top before it (`priorMark`). If `mark` is no longer on top,
 * something else changed the document in between and nothing is touched.
 */
async function stepBackOver(
  docId: string,
  mark: number,
  priorMark: number | undefined
): Promise<UndoResult[]> {
  const bridge = window.librarius.file;
  const state = await bridge.undoState(docId);
  if (state.undoMark !== mark) throw new Error(NOT_LATEST);
  if (isPartlyLost(state, priorMark)) throw new Error(PARTLY_LOST);
  const results: UndoResult[] = [];
  for (let count = 0; count < MOST_STEPS; count += 1) {
    const result = await bridge.undo(docId);
    results.push(result);
    if (!result.applied || result.undoMark === priorMark) break;
  }
  return results;
}

/** The footer's "Undo": takes back the one change its line describes, and only that. */
export async function undoChange(
  docId: string,
  mark: number,
  priorMark: number | undefined
): Promise<void> {
  if (stepIsRunning) return;
  await runSteps('undo', docId, () => stepBackOver(docId, mark, priorMark));
}

export function undoActive(): Promise<void> {
  return stepHistory('undo');
}

export function redoActive(): Promise<void> {
  return stepHistory('redo');
}

/**
 * Reads what the Undo/Redo controls should enable. A document that has just
 * closed is the only realistic failure, and "both disabled" is the honest
 * answer to it — nothing the attorney could act on.
 */
export async function readUndoState(docId: string | null): Promise<UndoState> {
  if (docId === null) return NO_HISTORY;
  try {
    return await window.librarius.file.undoState(docId);
  } catch {
    return NO_HISTORY;
  }
}
