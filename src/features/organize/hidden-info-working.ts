/**
 * The strip shown while Remove hidden information looks at a document or
 * cleans it: what it is doing, the page it is on, and a Cancel that stops it
 * between pages. Nothing is written until a run has finished, so a cancelled
 * run leaves the file exactly as it was.
 */

import { IPC } from '@shared/ipc';
import { STOPPED_NOTHING_CHANGED } from '@shared/progress';
import type { ProgressEvent } from '@shared/types';
import { CANCELLED, answerPrompt, askInStrip, useDocumentPromptStore } from './document-prompt';
import type { DocumentPrompt } from './document-prompt';

const STOP = 'stop';

function working(docId: string, message: string): DocumentPrompt {
  return {
    docId,
    message,
    details: [],
    choices: [{ id: STOP, label: 'Cancel', variant: 'quiet' }],
  };
}

/** "Checking pages by drawing them – page 12 of 65". */
export function workingLine(label: string, event: ProgressEvent | null): string {
  if (event === null || event.total <= 0) return `${label}…`;
  const page = event.current.toLocaleString('en-US');
  const total = event.total.toLocaleString('en-US');
  return `${event.phase} – page ${page} of ${total}`;
}

/** True for the failure a cancelled look or removal ends with. */
export function wasStopped(error: unknown): boolean {
  return error instanceof Error && error.message.includes(STOPPED_NOTHING_CHANGED);
}

/**
 * Runs `work` with the working strip up. Cancel asks main to stop; `work` then
 * rejects with the "stopped" failure, which the caller reports as a notice,
 * not an error.
 */
export async function whileWorking<T>(
  docId: string,
  label: string,
  work: () => Promise<T>
): Promise<T> {
  let shown = working(docId, workingLine(label, null));
  void askInStrip(shown).then((choice) => {
    if (choice === STOP) void window.librarius.ops.cancelHidden(docId);
  });
  const unsubscribe = window.librarius.onProgress(IPC.ops.progress, (event) => {
    if (event.docId !== docId || useDocumentPromptStore.getState().prompt !== shown) return;
    shown = working(docId, workingLine(label, event));
    useDocumentPromptStore.setState({ prompt: shown });
  });
  try {
    return await work();
  } finally {
    unsubscribe();
    if (useDocumentPromptStore.getState().prompt === shown) answerPrompt(CANCELLED);
  }
}
