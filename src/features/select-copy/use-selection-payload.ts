/**
 * Reading a selection through the engine for the menu.
 *
 * `payload: undefined` means still working – the menu shows what page it is
 * reading rather than four dead rows – and `null` means there is nothing
 * usable here (no body text, or no text layer at all), which disables the
 * actions instead of copying an empty string. `failed` is the third case: the
 * selection could not be read in full, and the menu says so.
 *
 * `prefix` is an input, not an argument: changing the document's source label
 * has to re-format the cite shown on the menu, and re-running the whole pass is
 * cheap because every page it touches is already classified and cached.
 *
 * The answer remembers WHICH inputs produced it, so a stale result is never
 * shown and the pending state costs no state write of its own – inputs that no
 * longer match ARE the pending state.
 */

import { useEffect, useState } from 'react';
import type { SelectCopyEngineHandle } from './engine';
import type { ReadProgress, SelectionPayload } from './selection-payload';

interface Answer {
  engine: SelectCopyEngineHandle;
  selection: unknown;
  prefix: string;
  payload: SelectionPayload | null;
  failed: boolean;
}

export interface SelectionReading {
  payload: SelectionPayload | null | undefined;
  /** Which page of a long selection is being read; null before the first. */
  progress: ReadProgress | null;
  failed: boolean;
}

/** A long read reports every page; the menu repaints for one in this many. */
const PROGRESS_EVERY = 8;

export function useSelectionPayload(
  engine: SelectCopyEngineHandle | null,
  selection: unknown,
  prefix: string
): SelectionReading {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [progress, setProgress] = useState<ReadProgress | null>(null);

  useEffect(() => {
    if (engine === null) return;
    let cancelled = false;
    engine.setCitePrefix(prefix);
    const report = (next: ReadProgress): void => {
      if (!cancelled && (next.page % PROGRESS_EVERY === 0 || next.page === next.of)) {
        setProgress(next);
      }
    };

    engine
      .selectionPayload(selection, report)
      .then((payload) => {
        if (!cancelled) setAnswer({ engine, selection, prefix, payload, failed: false });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAnswer({ engine, selection, prefix, payload: null, failed: true });
        console.error('This selection could not be read.', error);
      });

    return () => {
      cancelled = true;
    };
  }, [engine, prefix, selection]);

  if (engine === null) return { payload: null, progress: null, failed: false };
  const current =
    answer !== null &&
    answer.engine === engine &&
    answer.selection === selection &&
    answer.prefix === prefix;
  if (!current) return { payload: undefined, progress, failed: false };
  return { payload: answer.payload, progress: null, failed: answer.failed };
}
