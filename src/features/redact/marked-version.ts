/**
 * The marks on a document together with the version they are drawn on.
 *
 * A question stays on screen for as long as the attorney likes, and Undo (a
 * menu key, which a dialog does not stop) can renumber the pages behind it. The
 * marks follow their pages; a copy taken before the question does not, and
 * would burn the wrong page. So the version is taken in the same breath as the
 * marks, and the main process refuses the run unless it still holds that one.
 */

import type { RedactionBox } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { marksOf, useRedactionStore } from './redaction-store';

export interface MarkedVersion {
  marks: readonly RedactionBox[];
  /** Undefined when the document is no longer open: the run is refused. */
  revision: number | undefined;
}

export function markedVersionOf(docId: string): MarkedVersion {
  // Its marks wherever they are held: a save can be asked for from another tab.
  const marks = marksOf(useRedactionStore.getState(), docId);
  const session = useAppStore.getState().sessions.find((item) => item.id === docId);
  return { marks, revision: session?.revision };
}
