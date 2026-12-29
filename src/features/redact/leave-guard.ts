// #seam:marks-ask-first
/**
 * The one call every way out of the app other than Save makes before it lets
 * a document go: print, export, send for signature, copy pages out, split.
 *
 * Cheap on purpose: with nothing marked it answers from the store and loads
 * nothing. Only a marked document pulls the gate (and its dialog) in – the
 * same rule save-gates.ts follows.
 */

import { whenSettled } from '@renderer/app/document-work';
import { useAppStore } from '@renderer/app/store';
import type { ExitKind } from './exit-messages';
import { hasPendingMarks } from './redaction-store';

export type { ExitKind } from './exit-messages';

/**
 * What the footer says an exit is waiting for. Copying pages out and splitting
 * are absent: they ask from inside their own turn on the document, which
 * already began after every earlier change (src/app/document-work.ts).
 */
const WAITS_TO: Partial<Record<ExitKind, string>> = {
  print: 'printing',
  export: 'exporting',
  esign: 'sending',
};

/** A gate that cannot be asked is never taken as permission to leave. */
export async function clearedToLeave(docId: string, exit: ExitKind): Promise<boolean> {
  const next = WAITS_TO[exit];
  if (next !== undefined) await whenSettled(docId, next);
  if (!hasPendingMarks(docId)) return true;
  try {
    const gate = await import('./exit-gate');
    return await gate.exitGateFor(docId, exit);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    useAppStore
      .getState()
      .setError(`Could not ask about this document's redaction marks, so nothing left. ${reason}`);
    return false;
  }
}
