/**
 * Every comment in the open document, for a side panel: page, author, date,
 * the words it is about and the first lines of each, replies under the comment
 * they answer. Click one to go to it – it opens and flashes on the page. A
 * filter appears once there are more than a handful, and the summary goes out
 * as Word or PDF. It re-reads itself after every change, undo and redo –
 * nothing here needs refreshing by hand. The name new comments are signed
 * with is set here.
 */

import { useMemo } from 'react';
import { useActiveSession } from '@renderer/app/store';
import { useViewerApi } from '@renderer/components/viewer';
import { matchesCommentFilter, threadComments } from '@shared/comment-order';
import type { CommentNote } from '@shared/types';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { INPUT, Notice, PanelState, TYPE, Working } from '@renderer/components/panel';
import { MessagesSquare, SearchX } from 'lucide-react';
import { DEFAULT_AUTHOR, setCommentAuthor, useCommentAuthorSetting } from './comment-author';
import { CommentRow } from './comment-row';
import { notesFor, setCommentFilter, showNote, useCommentsStore } from './comments-store';
import { countLabel } from './note-format';
import { SummaryBar } from './summary-bar';
import { useCommentSync } from './use-comment-sync';

export const HOW_TO_ADD =
  'To add one, select words on the page and choose Comment. Or choose Comment on the quick ' +
  'tools bar, then click the spot where the note belongs.';

/** A filter is offered once a list is long enough to need one. */
export const FILTER_FROM = 6;

function AuthorField() {
  const value = useCommentAuthorSetting();
  return (
    <label className="flex flex-col gap-1 border-b border-armory-border px-4 py-3">
      <span className={TYPE.label}>Your name on new comments</span>
      <input
        value={value}
        placeholder={DEFAULT_AUTHOR}
        maxLength={64}
        onChange={(event) => setCommentAuthor(event.target.value)}
        className={INPUT}
      />
    </label>
  );
}

function FilterField({ value }: { value: string }) {
  return (
    <label className="flex flex-col gap-1 border-b border-armory-border px-4 py-3">
      <span className={TYPE.label}>Show only comments that mention</span>
      <input
        type="search"
        value={value}
        placeholder="A word or an author"
        onChange={(event) => setCommentFilter(event.target.value)}
        className={INPUT}
      />
    </label>
  );
}

function CommentList({
  docId,
  notes,
  filter,
}: {
  docId: string;
  notes: CommentNote[];
  filter: string;
}) {
  const api = useViewerApi();
  const openId = useCommentsStore((state) => state.openId);
  const rows = useMemo(
    () => threadComments(notes).filter(({ note }) => matchesCommentFilter(note, filter)),
    [filter, notes]
  );
  const show = (note: CommentNote): void => {
    api?.goToPage(note.page);
    showNote(note.id);
  };
  if (rows.length === 0) {
    return (
      <PanelState icon={SearchX} title="No comments match">
        Clear the filter to see them all.
      </PanelState>
    );
  }
  return (
    <ul aria-label="Comments" className="min-h-0 flex-1 overflow-y-auto">
      {rows.map(({ note, depth }) => (
        <CommentRow
          key={note.id}
          docId={docId}
          note={note}
          depth={depth}
          open={note.id === openId}
          onShow={show}
        />
      ))}
    </ul>
  );
}

function PanelBody({ docId }: { docId: string }) {
  const loaded = useCommentsStore((state) => state.docId === docId && state.source !== null);
  const notes = useCommentsStore((state) => notesFor(state, docId));
  const error = useCommentsStore((state) => (state.docId === docId ? state.error : null));
  const filter = useCommentsStore((state) => state.filter);
  const shown = useMemo(
    () => notes.filter((note) => matchesCommentFilter(note, filter)).length,
    [filter, notes]
  );

  if (error !== null) {
    return (
      <div className="p-4">
        <Notice tone="error" title="The comments could not be read">
          {error}
        </Notice>
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="p-4">
        <Working phase="Reading the comments…" percent={null} />
      </div>
    );
  }
  return (
    <>
      <div className="border-b border-armory-border px-4 py-2">
        <span className={TYPE.help}>{countLabel(shown, notes.length)}</span>
      </div>
      <SummaryBar docId={docId} filter={filter} shown={shown} />
      <AuthorField />
      {(notes.length >= FILTER_FROM || filter !== '') && <FilterField value={filter} />}
      {notes.length === 0 ? (
        <PanelState icon={MessagesSquare} title="No comments in this document yet">
          {HOW_TO_ADD}
        </PanelState>
      ) : (
        <CommentList docId={docId} notes={notes} filter={filter} />
      )}
    </>
  );
}

export function CommentsPanel() {
  useCommentSync();
  const session = useActiveSession();
  if (session === null) {
    return <NoDocumentState job="read and add comments" />;
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelBody docId={session.id} />
    </div>
  );
}
