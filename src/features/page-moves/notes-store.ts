/**
 * What the attorney must be told when a page operation took pending work with
 * it. Kept per document and shown in a strip above the page until they put it
 * away: the footer's one-line notice is overwritten a moment later by the
 * operation's own receipt ("Deleted 1 page. 2 left."), and "my marks are gone"
 * must never be something they find out after sending the file.
 */

import { create } from 'zustand';

interface PageMoveNotesState {
  notes: Record<string, string[]>;
  add(docId: string, note: string): void;
  dismiss(docId: string): void;
  retainDocuments(docIds: readonly string[]): void;
}

export const usePageMoveNotes = create<PageMoveNotesState>((set) => ({
  notes: {},
  add: (docId, note) =>
    set((state) => ({ notes: { ...state.notes, [docId]: [...(state.notes[docId] ?? []), note] } })),
  dismiss: (docId) =>
    set((state) => {
      const { [docId]: _gone, ...rest } = state.notes;
      return { notes: rest };
    }),
  retainDocuments: (docIds) =>
    set((state) => {
      const kept = Object.entries(state.notes).filter(([docId]) => docIds.includes(docId));
      return kept.length === Object.keys(state.notes).length
        ? state
        : { notes: Object.fromEntries(kept) };
    }),
}));
