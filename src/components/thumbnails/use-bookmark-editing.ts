/**
 * Writing bookmarks back: one `ops:bookmarksSet` round trip, then the session
 * is re-read so the tab's unsaved dot and the viewer's bytes match what is now
 * in the document (UI golden rule 3), and the rail re-reads the outline from
 * `ops:bookmarksGet` rather than trusting its own copy.
 */

import { useCallback, useState } from 'react';
import type { BookmarkNode } from '@shared/types';
import { describeError, describeFailure } from '@renderer/lib/describe-error';
import { whileChanging } from '../../app/document-work';
import { useAppStore } from '../../app/store';

const UPDATING = 'Updating bookmarks';

export interface BookmarkEditor {
  busy: boolean;
  error: string | null;
  /** Replaces the whole outline, then reports `receipt` in the status footer. */
  save(tree: readonly BookmarkNode[], receipt: string): Promise<void>;
}

export function useBookmarkEditor(docId: string | null, onSaved: () => void): BookmarkEditor {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(
    async (tree: readonly BookmarkNode[], receipt: string): Promise<void> => {
      if (docId === null) return;
      await whileChanging(docId, UPDATING, async () => {
        const store = useAppStore.getState();
        setBusy(true);
        setError(null);
        store.setBusy(UPDATING);
        try {
          await window.librarius.ops.bookmarksSet(docId, [...tree]);
          store.replaceSession(await window.librarius.file.read(docId));
          useAppStore.getState().setNotice(receipt);
          onSaved();
        } catch (caught) {
          setError(describeError(caught));
          useAppStore
            .getState()
            .setError(describeFailure('Could not change the bookmarks:', caught));
        } finally {
          setBusy(false);
          useAppStore.getState().setBusy(null);
        }
      });
    },
    [docId, onSaved]
  );

  return { busy, error, save };
}
