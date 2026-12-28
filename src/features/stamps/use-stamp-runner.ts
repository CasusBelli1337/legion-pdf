/**
 * Runs one stamping operation at a time and keeps the panel honest about it:
 * a plain-English label while it works, live "Page 12 / 65" off `stamp:progress`,
 * the receipt when it lands, and a plain-English error when it does not.
 *
 * Re-reading the session after every op is what swaps the new bytes into the
 * viewer, so the stamp appears without the attorney refreshing anything
 * (UI golden rule 3: refresh after mutation).
 */

import { useCallback, useEffect, useState } from 'react';
import { IPC } from '@shared/ipc';
import type { ProgressEvent } from '@shared/types';
import { describeError } from '@renderer/lib/describe-error';
import { whileChanging } from '@renderer/app/document-work';
import { useAppStore, type HistoryEvent } from '@renderer/app/store';
import { ChangeTakenBack } from '@renderer/features/signed/signed-gate';
import { offerUndo, trackChange } from '@renderer/features/undo/undo-offer';

export interface StampRunner {
  /** What is happening right now, or null when idle. */
  busy: string | null;
  progress: ProgressEvent | null;
  error: string | null;
  receipt: string | null;
  run(label: string, work: () => Promise<string>): Promise<void>;
  dismiss(): void;
}

/**
 * What an operation left behind: its receipt, or the reason it did not land.
 * `takenBack` is the attorney's own Cancel on a signed PDF – news, not a failure.
 */
export type OpOutcome =
  { ok: true; receipt: string } | { ok: false; message: string; takenBack: boolean };

/**
 * A new change makes an earlier failure on the same document old news, so it
 * leaves the footer as the change starts. Another document's error stays.
 */
export function clearStaleError(docId: string): void {
  const store = useAppStore.getState();
  if (store.error !== null && (store.errorDocId === docId || store.errorDocId === null)) {
    store.setError(null);
  }
}

/** A change that did not land, to the footer: red for a failure, a plain line for a Cancel. */
export function reportOpFailure(
  caught: unknown,
  docId: string
): { message: string; takenBack: boolean } {
  const message = describeError(caught);
  const takenBack = caught instanceof ChangeTakenBack;
  if (takenBack) useAppStore.getState().setNotice(message, docId);
  else useAppStore.getState().setError(message, docId);
  return { message, takenBack };
}

/**
 * The completion path EVERY document edit shares, without the panel state — so
 * a caller that has no panel (the selection menu's Highlight) still lands in the
 * same place a stamp does: the new bytes re-read into the session, which
 * re-renders the page, carries the dirty flag over and re-enables Undo, plus a
 * receipt in the footer scoped to the document that earned it – with an Undo
 * link beside it when the op really added a step to the history.
 *
 * Calling this directly rather than `window.librarius.stamp.*` is what stops an
 * edit from reaching the file while the screen says nothing happened (F-2).
 */
export function runDocumentOp(
  docId: string,
  label: string,
  work: () => Promise<string>
): Promise<OpOutcome> {
  // Whole or not at all: a save asked for meanwhile waits for the last step and the re-read.
  return whileChanging(docId, label, () => changeAndShow(docId, label, work));
}

async function changeAndShow(
  docId: string,
  label: string,
  work: () => Promise<string>
): Promise<OpOutcome> {
  useAppStore.getState().setBusy(label);
  clearStaleError(docId);
  try {
    const receipt = await trackChange(docId, work);
    const refreshed = useAppStore.getState();
    refreshed.replaceSession(await window.librarius.file.read(docId));
    refreshed.setNotice(receipt, docId);
    offerUndo(docId, receipt);
    return { ok: true, receipt };
  } catch (caught) {
    return { ok: false, ...reportOpFailure(caught, docId) };
  } finally {
    useAppStore.getState().setBusy(null);
  }
}

/**
 * "Stamped MER000001 through MER000040" is false the moment Undo takes the
 * numbers off, so any undo or redo on this document retires the receipt.
 */
export function retiresReceipt(
  step: Pick<HistoryEvent, 'docId'> | null,
  docId: string | null
): boolean {
  return step !== null && step.docId === docId;
}

export function useStampRunner(docId: string | null): StampRunner {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);

  // Subscribed only while an operation runs, so no stray event can report
  // progress on something that already finished.
  useEffect(() => {
    if (busy === null) return;
    return window.librarius.onProgress(IPC.stamp.progress, (event) => {
      if (event.docId === docId) setProgress(event);
    });
  }, [busy, docId]);

  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        const step = state.lastHistoryEvent;
        if (step !== previous.lastHistoryEvent && retiresReceipt(step, docId)) setReceipt(null);
      }),
    [docId]
  );

  const run = useCallback(
    async (label: string, work: () => Promise<string>): Promise<void> => {
      if (docId === null) return;
      setBusy(label);
      setError(null);
      setReceipt(null);
      setProgress(null);
      const outcome = await runDocumentOp(docId, label, work);
      if (outcome.ok) setReceipt(outcome.receipt);
      else if (outcome.takenBack) setReceipt(outcome.message);
      else setError(outcome.message);
      setBusy(null);
      setProgress(null);
    },
    [docId]
  );

  const dismiss = useCallback(() => {
    setError(null);
    setReceipt(null);
    useAppStore.getState().setError(null);
    useAppStore.getState().setNotice(null);
  }, []);

  return { busy, progress, error, receipt, run, dismiss };
}
