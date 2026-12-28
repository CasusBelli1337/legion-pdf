/**
 * What the attorney has already told us about each signed document: that they
 * were asked about changing it (asked once per document, never again), and
 * which notice they closed. Kept per document id, so it ends with the tab.
 */

import { create } from 'zustand';

/** The two things the notice can be saying; closing one does not close the other. */
export type NoticeKind = 'signed' | 'removed';

interface SignedState {
  answered: Record<string, true>;
  dismissed: Record<string, NoticeKind>;
}

export const useSignedStore = create<SignedState>(() => ({ answered: {}, dismissed: {} }));

export function hasAnswered(docId: string): boolean {
  return useSignedStore.getState().answered[docId] === true;
}

export function markAnswered(docId: string): void {
  useSignedStore.setState((state) => ({ answered: { ...state.answered, [docId]: true } }));
}

export function dismissNotice(docId: string, kind: NoticeKind): void {
  useSignedStore.setState((state) => ({ dismissed: { ...state.dismissed, [docId]: kind } }));
}
