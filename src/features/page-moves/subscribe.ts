// #seam:page-moves
/**
 * The one listener for "this document's pages were renumbered". Subscribed at
 * start-up, so it holds whichever tool is open. Everything that pins pending
 * work to a page number follows here; a new kind of pending work adds itself
 * to FOLLOWERS, and `page-moves.test.ts` fails if a store that pins work to a
 * page is not on the list.
 */

import type { PageNews } from '@shared/types';
import type { Unsubscribe } from '@shared/bridge';
import { useAppStore } from '@renderer/app/store';
import { useEsignStore } from '@renderer/features/esign/request-store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { usePlacementStore } from '@renderer/features/signature/placement-store';
import { droppedNote } from './follow';
import { usePageMoveNotes } from './notes-store';
import { notePagesNews } from './pages-now';

/** Each returns the sentence to show when work went away, or null. */
export const FOLLOWERS: Readonly<Record<string, (docId: string, move: PageNews) => string | null>> =
  {
    redactionMarks: (docId, move) => useRedactionStore.getState().followPages(docId, move),
    placedSignatures: (docId, move) =>
      droppedNote(usePlacementStore.getState().followPages(docId, move), 'signature', 'signatures'),
    esignFields: (docId, move) =>
      droppedNote(
        useEsignStore.getState().followPages(docId, move),
        'e-signature field',
        'e-signature fields'
      ),
  };

export function applyPageMove(docId: string, move: PageNews): void {
  notePagesNews(docId);
  for (const follow of Object.values(FOLLOWERS)) {
    const note = follow(docId, move);
    if (note !== null) usePageMoveNotes.getState().add(docId, note);
  }
}

/**
 * Also keeps redaction marking on the document in front, whatever tool is
 * open, and forgets what belonged to documents that have closed.
 */
export function followPageMoves(): Unsubscribe {
  const stopSessions = useAppStore.subscribe((state, previous) => {
    if (state.activeId !== previous.activeId) {
      useRedactionStore.getState().forDocument(state.activeId);
    }
    if (state.sessions === previous.sessions) return;
    const open = state.sessions.map((session) => session.id);
    useRedactionStore.getState().retainDocuments(open);
    usePageMoveNotes.getState().retainDocuments(open);
  });
  const stopMoves = window.librarius.file.onPagesMoved(({ docId, move }) =>
    applyPageMove(docId, move)
  );
  return () => {
    stopSessions();
    stopMoves();
  };
}
