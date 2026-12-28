/**
 * One comment change at a time, with its state for the control that started
 * it: busy while it runs (Save and Delete disable), and the plain-English
 * reason when it did not land — shown right there, not only in the footer.
 */

import { useCallback, useState } from 'react';
import type { OpOutcome } from '../stamps/use-stamp-runner';

export interface NoteChange {
  busy: boolean;
  problem: string | null;
  /** Runs the change; `after` only when it landed. */
  settle(work: () => Promise<OpOutcome>, after: () => void): void;
}

export function useNoteChange(): NoteChange {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const settle = useCallback((work: () => Promise<OpOutcome>, after: () => void): void => {
    setBusy(true);
    setProblem(null);
    void work().then((outcome) => {
      setBusy(false);
      if (outcome.ok) after();
      // A Cancel on a signed PDF is not a problem with the note; the footer says what happened.
      else if (!outcome.takenBack) setProblem(outcome.message);
    });
  }, []);

  return { busy, problem, settle };
}
