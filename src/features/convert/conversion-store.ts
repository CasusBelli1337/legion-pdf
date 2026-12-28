/**
 * What each converted web page said about the local files it asked for, kept
 * per document so the notice above the footer can name them and offer to
 * convert again with the ones that were left out. Nothing here is saved: it
 * describes a conversion that happened in this session.
 */

import { create } from 'zustand';
import type { ConversionLocalFiles } from '@shared/types';

export interface ConversionRecord {
  /** The page that was converted, as the attorney opened it. */
  sourcePath: string;
  sourceName: string;
  localFiles: ConversionLocalFiles;
}

interface ConversionState {
  byDoc: Record<string, ConversionRecord>;
  /** Keeps a record only when the page asked for a local file at all. */
  remember(docId: string, sourcePath: string, localFiles: ConversionLocalFiles | undefined): void;
  forget(docId: string): void;
  /** Drops the records of documents that are no longer open. */
  keepOnly(openDocIds: readonly string[]): void;
}

function nameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function without(byDoc: Record<string, ConversionRecord>, docId: string) {
  const { [docId]: _gone, ...rest } = byDoc;
  return rest;
}

export const useConversionStore = create<ConversionState>((set) => ({
  byDoc: {},
  remember: (docId, sourcePath, localFiles) => {
    if (localFiles === undefined) return;
    if (localFiles.used.length === 0 && localFiles.offered.length === 0) return;
    const record = { sourcePath, sourceName: nameOf(sourcePath), localFiles };
    set((state) => ({ byDoc: { ...state.byDoc, [docId]: record } }));
  },
  forget: (docId) => set((state) => ({ byDoc: without(state.byDoc, docId) })),
  keepOnly: (openDocIds) =>
    set((state) => ({
      byDoc: Object.fromEntries(
        Object.entries(state.byDoc).filter(([docId]) => openDocIds.includes(docId))
      ),
    })),
}));

export function useConversionRecord(docId: string | null): ConversionRecord | null {
  return useConversionStore((state) => (docId === null ? null : (state.byDoc[docId] ?? null)));
}
