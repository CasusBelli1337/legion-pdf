/**
 * The Bates history, remembered between launches and kept in step with Undo.
 *
 * A run is written ONLY after the main process has stamped it. Undo takes that
 * run back out — the numbers are off the page again, so offering to continue
 * past them would skip a block of the series — and Redo puts the same entry
 * back. That listener lives at module scope rather than in the panel, because
 * the attorney can close the Bates panel and press Ctrl+Z an hour later.
 *
 * Stored like every other stamp setting (../../lib/persisted-settings): parsed
 * on every read, so a corrupt or hand-edited entry falls back to "no history".
 * It holds prefixes, numbers, dates and file NAMES, which the owner allowed for
 * this one setting; never a path and never anything from inside a document.
 */

import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { useAppStore, type HistoryEvent } from '@renderer/app/store';
import { persistedSetting, type PersistedSetting } from '@renderer/lib/persisted-settings';
import {
  forgetPrefix,
  parseBatesHistory,
  parseBatesTag,
  recordRun,
  sameRun,
  withdrawRun,
  type BatesRun,
  type BatesRunKey,
} from './bates-history';

export interface BatesHistoryState {
  /** Newest first. */
  runs: BatesRun[];
  /** Runs an undo took out, newest last, so a redo restores the very same entry. */
  undone: BatesRun[];
  /** The run each open document was last stamped with. Not kept between launches. */
  stampedOn: Readonly<Record<string, BatesRunKey>>;
  /** `docId`: the document the numbers went on. */
  record(run: BatesRun, docId: string): void;
  forget(prefix: string): void;
  clear(): void;
  /** An undo or redo that applied; anything but a Bates run is ignored. */
  stepped(event: Pick<HistoryEvent, 'direction' | 'tag'>): void;
}

type Persisted = PersistedSetting<BatesRun[]>;

function undoneAfter(state: BatesHistoryState, event: Pick<HistoryEvent, 'direction' | 'tag'>) {
  const key = parseBatesTag(event.tag);
  if (key === null) return null;
  if (event.direction === 'undo') {
    const { runs, removed } = withdrawRun(state.runs, key);
    return removed === null ? null : { runs, undone: [...state.undone, removed] };
  }
  const index = state.undone.findLastIndex((run) => sameRun(run, key));
  const restored = state.undone[index];
  if (restored === undefined) return null;
  return {
    runs: recordRun(state.runs, restored),
    undone: state.undone.filter((_run, at) => at !== index),
  };
}

export function createBatesHistoryStore(
  memory: Persisted
): UseBoundStore<StoreApi<BatesHistoryState>> {
  return create<BatesHistoryState>((set) => {
    const save = (runs: BatesRun[]) => {
      memory.write(runs);
      return runs;
    };
    return {
      runs: memory.read(),
      undone: [],
      stampedOn: {},
      record: (run, docId) =>
        set((state) => ({
          runs: save(recordRun(state.runs, run)),
          stampedOn: { ...state.stampedOn, [docId]: run },
        })),
      forget: (prefix) => set((state) => ({ runs: save(forgetPrefix(state.runs, prefix)) })),
      clear: () => set({ runs: save([]), undone: [] }),
      stepped: (event) =>
        set((state) => {
          const next = undoneAfter(state, event);
          return next === null ? state : { runs: save(next.runs), undone: next.undone };
        }),
    };
  });
}

export const batesHistoryMemory = persistedSetting('bates-history', 1, parseBatesHistory);
export const useBatesHistory = createBatesHistoryStore(batesHistoryMemory);

useAppStore.subscribe((state, previous) => {
  const event = state.lastHistoryEvent;
  if (event === null || event === previous.lastHistoryEvent) return;
  useBatesHistory.getState().stepped(event);
});
