// #seam:marks-ask-first
/**
 * A file whose marks are not applied is not taken into another document. Its bytes
 * still hold the marked words, and the marks stay behind on its own tab: the new
 * document would show what the attorney meant to destroy, with nothing to say so.
 */

import type { MergeSource } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { samePath } from '@renderer/lib/same-path';
import { hasPendingMarks } from './redaction-store';

/** The open, marked documents among these sources; a file on disk counts when it is open in a tab. */
function markedAmong(sources: readonly MergeSource[]): string[] {
  const { sessions } = useAppStore.getState();
  return sessions
    .filter(({ id }) => hasPendingMarks(id))
    .filter(({ id, filePath }) =>
      sources.some(
        (source) =>
          source.docId === id ||
          (source.filePath !== undefined &&
            filePath !== null &&
            samePath(source.filePath, filePath))
      )
    )
    .map(({ fileName }) => fileName);
}

/** Throws, naming the files, when one still has marks. `then` ends the advice: "combine". */
export function refuseMarkedSources(sources: readonly MergeSource[], then: string): void {
  const names = markedAmong(sources);
  const last = names.pop();
  if (last === undefined) return;
  const who = names.length === 0 ? `${last} has` : `${names.join(', ')} and ${last} have`;
  throw new Error(
    `${who} redaction marks that are not applied yet. Apply or remove them, then ${then}.`
  );
}
