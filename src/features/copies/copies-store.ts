/**
 * The old words an edit or a cover left in bookmarks and tooltips, per
 * document, until the attorney decides. Nothing here is saved: it describes
 * one change made in this session, and it retires when that change is undone
 * or redone (the file is then not what the offer was made about).
 */

import { create } from 'zustand';
import type { WordCopy } from '@shared/types';
import type { HistoryEvent } from '@renderer/app/store';

export interface CopiesRecord {
  docId: string;
  /** Edit text offers to update the words; Cover and retype to take them out. */
  after: 'edit' | 'cover';
  items: WordCopy[];
  /** The history step the change made: a fix joins it while it is still the latest. */
  mark: number | undefined;
  /** The undo/redo count when the offer was made: any later step retires it. */
  historySeq: number;
}

interface CopiesState {
  byDoc: Record<string, CopiesRecord>;
  remember(record: CopiesRecord): void;
  /** Takes one copy off the offer (taken or left alone); the record goes with its last copy. */
  settle(docId: string, copy: Pick<WordCopy, 'kind' | 'id'>): void;
  forget(docId: string): void;
}

function without(byDoc: Record<string, CopiesRecord>, docId: string) {
  const { [docId]: _gone, ...rest } = byDoc;
  return rest;
}

export const useCopiesStore = create<CopiesState>((set) => ({
  byDoc: {},
  remember: (record) =>
    set((state) =>
      record.items.length === 0
        ? { byDoc: without(state.byDoc, record.docId) }
        : { byDoc: { ...state.byDoc, [record.docId]: record } }
    ),
  settle: (docId, copy) =>
    set((state) => {
      const record = state.byDoc[docId];
      if (record === undefined) return state;
      const items = record.items.filter((item) => item.kind !== copy.kind || item.id !== copy.id);
      if (items.length === 0) return { byDoc: without(state.byDoc, docId) };
      return { byDoc: { ...state.byDoc, [docId]: { ...record, items } } };
    }),
  forget: (docId) => set((state) => ({ byDoc: without(state.byDoc, docId) })),
}));

/** True once an undo or redo has stepped the record's document since the offer was made. */
export function isStale(record: CopiesRecord, event: HistoryEvent | null): boolean {
  return event !== null && event.docId === record.docId && event.seq > record.historySeq;
}

/** The offer for the document in front, or null when there is none (or it went stale). */
export function shownRecord(
  byDoc: Readonly<Record<string, CopiesRecord>>,
  activeId: string | null,
  event: HistoryEvent | null
): CopiesRecord | null {
  const record = activeId === null ? undefined : byDoc[activeId];
  return record === undefined || isStale(record, event) ? null : record;
}
