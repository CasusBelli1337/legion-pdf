/**
 * Keeps the comments list in step with the active document's bytes. Every op,
 * undo and redo ends by swapping a new bytes array into the session, so
 * watching that one value is what makes the panel and the page icons refresh
 * by themselves (UI golden rule 3). Mount it anywhere the list is shown; two
 * mounts cost one request, because `syncComments` ignores bytes it already asked about.
 */

import { useEffect } from 'react';
import { useActiveSession } from '../../app/store';
import { resetComments, syncComments } from './comments-store';

export function useCommentSync(): void {
  const session = useActiveSession();
  const docId = session?.id ?? null;
  const bytes = session?.bytes ?? null;

  useEffect(() => {
    if (docId === null || bytes === null) {
      resetComments();
      return;
    }
    void syncComments(docId, bytes);
  }, [bytes, docId]);
}
