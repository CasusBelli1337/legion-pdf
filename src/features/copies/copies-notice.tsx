/**
 * The strip above the footer after Edit text or Cover and retype left the old
 * words in a bookmark, a destination or a tooltip: each copy as it reads, and
 * what can be done – "Update it" / "Leave it" after an edit, "Remove from the
 * bookmark" / "Open Bookmarks" after a cover. Nothing changes until a button
 * is pressed. Part of the layout like the footer's own strips: it pushes the
 * page up, it never covers it.
 */

import { useEffect } from 'react';
import { BookmarkX, X } from 'lucide-react';
import type { WordCopy } from '@shared/types';
import { Button, TYPE } from '@renderer/components/panel';
import { useAppStore } from '@renderer/app/store';
import { shownRecord, useCopiesStore, type CopiesRecord } from './copies-store';
import { copyLine, stripTitle, takeHint, takeLabel } from './copies-text';
import { leaveCopy, openBookmarks, takeCopy } from './take-copy';

interface RowProps {
  record: CopiesRecord;
  copy: WordCopy;
  busy: boolean;
}

function CopyRow({ record, copy, busy }: RowProps) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={`min-w-0 break-words ${TYPE.item}`}>{copyLine(record.after, copy)}</span>
      <span className="flex shrink-0 gap-2">
        <Button
          kind="secondary"
          disabled={busy}
          title={takeHint(copy)}
          onClick={() => void takeCopy(record, copy)}
        >
          {takeLabel(record.after, copy)}
        </Button>
        {record.after === 'edit' && (
          <Button kind="secondary" disabled={busy} onClick={() => leaveCopy(record, copy)}>
            Leave it
          </Button>
        )}
        {record.after === 'cover' && copy.kind === 'bookmark' && (
          <Button kind="secondary" onClick={openBookmarks}>
            Open Bookmarks
          </Button>
        )}
      </span>
    </li>
  );
}

export function CopiesStrip({ record, busy }: { record: CopiesRecord; busy: boolean }) {
  return (
    <section
      aria-label="Old words still in bookmarks or tooltips"
      className="flex items-start gap-3 border-b border-armory-border bg-armory-elevated px-3 py-2"
    >
      <BookmarkX size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className={TYPE.heading}>{stripTitle(record)}</p>
        <ul className="flex max-h-28 flex-col gap-1.5 overflow-y-auto">
          {record.items.map((copy) => (
            <CopyRow key={`${copy.kind}:${copy.id}`} record={record} copy={copy} busy={busy} />
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => useCopiesStore.getState().forget(record.docId)}
        aria-label="Close – leave the words where they are"
        title="Close – leave the words where they are"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-armory-interactive hover:text-text-primary"
      >
        <X size={12} aria-hidden />
      </button>
    </section>
  );
}

export function CopiesNotice() {
  const docId = useAppStore((state) => state.activeId);
  const busy = useAppStore((state) => state.busy !== null);
  const event = useAppStore((state) => state.lastHistoryEvent);
  const byDoc = useCopiesStore((state) => state.byDoc);
  const record = shownRecord(byDoc, docId, event);
  const stale = docId !== null && byDoc[docId] !== undefined && record === null;
  useEffect(() => {
    // An undo or redo made the offer describe a file that is no longer in front.
    if (stale && docId !== null) useCopiesStore.getState().forget(docId);
  }, [stale, docId]);
  return record === null ? null : <CopiesStrip record={record} busy={busy} />;
}
