/**
 * What a redacted copy does not carry, said on the copy itself.
 *
 * The copy is built from the file, and a signature or e-signature field that
 * was placed but not saved is not in the file: it stays with the original. That
 * is right – a signature belongs to the document it was put on – but the copy
 * is what gets sent, so whoever opens it is told.
 */

import { countOf } from '@shared/plural';
import { useEsignStore } from '@renderer/features/esign/request-store';
import { usePageMoveNotes } from '@renderer/features/page-moves/notes-store';
import { liveSignatureCount } from '@renderer/features/signature/placement-store';

/** The sentence for the strip above the redacted copy. `noun` is in the singular. */
export function leftBehindNote(count: number, noun: string): string {
  const [what, are, place, belong] =
    count === 1
      ? [noun, 'is', 'it', 'it belongs']
      : [countOf(count, noun), 'are', 'them', 'they belong'];
  return (
    `The ${what} you placed on the original ${are} not on this redacted copy. ` +
    `Place ${place} again here if ${belong} on it.`
  );
}

export function noteWhatStayedBehind(sourceId: string, redactedId: string): void {
  const fields = useEsignStore.getState().fields.filter((field) => field.docId === sourceId);
  const waiting: [count: number, noun: string][] = [
    [liveSignatureCount(sourceId), 'signature'],
    [fields.length, 'e-signature field'],
  ];
  for (const [count, noun] of waiting) {
    if (count > 0) usePageMoveNotes.getState().add(redactedId, leftBehindNote(count, noun));
  }
}
