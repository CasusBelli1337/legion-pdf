/**
 * Leaving the app with work open – quitting, closing the window, restarting
 * for an update – and the one rule both zones follow for it.
 *
 * Some unsaved work never reaches the main-process byte store: redaction marks,
 * typed form answers and live signatures live in the renderer until a save
 * settles them. So main, which owns quit and window close
 * (electron/unsaved-guard.ts), asks the renderer what it holds and has it save
 * each document through its own Save, gates and all, over the `app:exitRequest`
 * / `app:exitResponse` round-trip. The renderer runs the same rule for the
 * updater's "Save all and restart" (src/app/exit-actions.ts).
 */

/** What one document has not got on disk, in the terms the prompts use. */
export interface UnsavedWork {
  /** Edits of any kind besides marks: changed bytes, typed answers, live signatures. */
  edits: boolean;
  /** Redaction marks drawn and not applied yet. Nothing is redacted until they are. */
  pendingMarks: number;
}

/** One open tab as the renderer sees it. `edits` here is only what main cannot see. */
export interface RendererWork extends UnsavedWork {
  docId: string;
}

/** What main asks of the renderer during an exit. */
export type ExitStep = { kind: 'inventory' } | { kind: 'save'; docId: string };

export interface ExitRequest {
  requestId: string;
  step: ExitStep;
}

export type ExitAnswer =
  /** Every open tab, work or not, so main knows which documents the renderer can save. */
  | { kind: 'inventory'; documents: RendererWork[] }
  /** False = do not leave: cancelled, held by a gate, or the write failed (and was said). */
  | { kind: 'save'; saved: boolean }
  | { kind: 'failed'; message: string };

export type ExitResponse = ExitAnswer & { requestId: string };

/**
 * The document carrying marks goes first. Its redaction question has to be
 * answered before any other file is written, and before the exit moves to
 * another tab: with the redaction panel open, switching documents clears the
 * marks. Stable, so every other document keeps its tab order.
 */
export function marksFirst<T extends Pick<UnsavedWork, 'pendingMarks'>>(
  documents: readonly T[]
): T[] {
  const marked = (document: T): number => (document.pendingMarks > 0 ? 0 : 1);
  return [...documents].sort((left, right) => marked(left) - marked(right));
}

/**
 * Saves one document after another. The first that does not land – a cancelled
 * question, a cancelled Save As, redactions applied to a copy instead, a failed
 * write – stops the exit, and the documents behind it are left alone rather than
 * half-saved.
 */
export async function settleInOrder<T>(
  documents: readonly T[],
  save: (document: T) => Promise<boolean>
): Promise<boolean> {
  for (const document of documents) {
    if (!(await save(document))) return false;
  }
  return true;
}
