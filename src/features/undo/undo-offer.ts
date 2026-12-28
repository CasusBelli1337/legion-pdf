/**
 * The footer's "Undo" link, as state: which change it takes back, and the
 * checks that keep it honest.
 *
 * A change earns the link only when it really added a step to the document's
 * history – the main process names each step with a mark (UndoState.undoMark),
 * read before and after the change. "No file was chosen, so nothing changed"
 * moved nothing, and an Undo beside it would take back the change BEFORE it.
 *
 * The link then lives only while its line is the footer's line and the
 * document is exactly as that change left it. Any later edit, undo, redo or
 * save swaps the session object, and the link goes with it; the click checks
 * the mark once more before anything is undone (src/app/undo-actions.ts).
 */

import { create } from 'zustand';
import type { DocumentSession } from '@shared/types';
import type { AppState } from '@renderer/app/store';
import { useAppStore } from '@renderer/app/store';
import { afterSignedChange } from '@renderer/features/signed/signed-gate';

export interface UndoOffer {
  docId: string;
  /** The footer line the link sits on; another line means another subject. */
  notice: string;
  /** The document as the change left it. */
  session: DocumentSession;
  /** The history step the change made – what the link takes back. */
  mark: number;
  /** The step before it, so a change made of several steps goes back whole. */
  priorMark: number | undefined;
}

/** Marks read around a change that has landed but whose line is not up yet. */
interface Measured {
  docId: string;
  mark: number;
  priorMark: number | undefined;
}

interface OfferState {
  offer: UndoOffer | null;
  measured: Measured | null;
}

export const useUndoOffer = create<OfferState>(() => ({ offer: null, measured: null }));

/** The history's top step, or null when it could not be read (then no offer is made). */
async function readMark(docId: string): Promise<{ mark: number | undefined } | null> {
  try {
    return { mark: (await window.librarius.file.undoState(docId)).undoMark };
  } catch {
    return null;
  }
}

/**
 * Wraps one change to `docId`: notes the history before and after it, so the
 * receipt that follows can carry an Undo that takes back exactly this change.
 */
export async function trackChange<T>(docId: string, work: () => Promise<T>): Promise<T> {
  useUndoOffer.setState({ measured: null });
  const before = await readMark(docId);
  const result = await work();
  const after = await readMark(docId);
  if (before !== null && after?.mark !== undefined && after.mark !== before.mark) {
    // A change to a digitally signed PDF is asked about once; Cancel undoes it and throws.
    await afterSignedChange(docId, before.mark);
    useUndoOffer.setState({ measured: { docId, mark: after.mark, priorMark: before.mark } });
  }
  return result;
}

/**
 * Called once the change's receipt is in the footer: binds the measured change
 * to that line and to the document as it now stands.
 */
export function offerUndo(docId: string, notice: string): void {
  const { measured } = useUndoOffer.getState();
  const session = useAppStore.getState().sessions.find((item) => item.id === docId);
  if (measured === null || measured.docId !== docId || session === undefined) {
    useUndoOffer.setState({ offer: null, measured: null });
    return;
  }
  useUndoOffer.setState({ offer: { ...measured, notice, session }, measured: null });
}

export function dismissOffer(): void {
  useUndoOffer.setState({ offer: null });
}

type FooterState = Pick<AppState, 'activeId' | 'notice' | 'noticeDocId' | 'busy' | 'sessions'>;

/** True while the link still describes the line on screen and the document as it is. */
export function isOfferLive(offer: UndoOffer | null, state: FooterState): offer is UndoOffer {
  if (offer === null || state.busy !== null) return false;
  if (state.activeId !== offer.docId || state.noticeDocId !== offer.docId) return false;
  if (state.notice !== offer.notice) return false;
  return state.sessions.find((item) => item.id === offer.docId) === offer.session;
}

/** True while the footer's Undo link is up – the receipt it sits on waits for it. */
export function useUndoLive(): boolean {
  const offer = useUndoOffer((state) => state.offer);
  return useAppStore((state) => isOfferLive(offer, state));
}
