/**
 * Comments on one page, drawn through the viewer's overlay seam: an icon at
 * every sticky note, the new note's editor while one is being written (with a
 * dashed preview of the words it is about), the open comment's card and
 * outline, the flash when the panel points at one, and – while the Comment
 * tool is armed – the sheet that turns a click on the page into a new note.
 *
 * pdf.js does not draw /Text annotations in this viewer (its own-canvas
 * annotations are only placed by an annotation layer, and ours hands that
 * layer form widgets alone), so these icons are the one place a note shows.
 * Highlights and other marks it does draw, from their appearance streams; a
 * click on highlighted words is caught by ./use-comment-clicks.
 */

import { useMemo } from 'react';
import type { MouseEvent } from 'react';
import { MessageSquareText } from 'lucide-react';
import type { CommentNote } from '@shared/types';
import { useViewerApi } from '@renderer/components/viewer';
import type { Box, PageOverlayContext } from '@renderer/components/viewer';
import { useMarkupTool } from '../markup/markup-tool';
import { iconBoxAt, localBoxes, notePreview, unionBox } from './note-format';
import { DraftCard, NoteCard } from './note-cards';
import { DraftWords, FlashRing, OpenOutline } from './note-marks';
import { openNote, startDraft, useCommentsStore } from './comments-store';
import type { CommentDraft } from './comments-store';

function CommentSurface({ context, docId }: { context: PageOverlayContext; docId: string }) {
  const api = useViewerApi();
  const onMouseDown = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || api === null) return;
    // Keeps focus where the new note's editor is about to put it.
    event.preventDefault();
    const at = api.clientToPdf(context.page, { x: event.clientX, y: event.clientY });
    if (at !== null) startDraft({ docId, page: context.page, at });
  };
  return (
    <div
      data-markup-surface="comment"
      title="Click where the comment belongs"
      onMouseDown={onMouseDown}
      className="pointer-events-auto absolute inset-0"
    />
  );
}

const ICON =
  'pointer-events-auto absolute flex items-center justify-center rounded-md bg-brand-600 ' +
  'text-text-on-brand shadow-glow-sm transition-colors duration-150 hover:bg-brand-500';

function NoteIcon({ note, box, open }: { note: CommentNote; box: Box; open: boolean }) {
  const author = note.author === '' ? 'Comment' : `Comment from ${note.author}`;
  return (
    <button
      type="button"
      data-comment-id={note.id}
      aria-label={`${author}: ${notePreview(note.text, 1, 60)}`}
      aria-expanded={open}
      title={notePreview(note.text, 1, 80)}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={() => openNote(open ? null : note.id)}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      className={`${ICON} ${open ? 'ring-2 ring-armory-focus' : ''}`}
    >
      <MessageSquareText size={13} aria-hidden />
    </button>
  );
}

function DraftOnPage({ context, draft }: { context: PageOverlayContext; draft: CommentDraft }) {
  if (draft.words === undefined) {
    const anchor = iconBoxAt(context, draft.at);
    return (
      <>
        <div
          aria-hidden
          style={{ left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height }}
          className="absolute rounded-md border-2 border-dashed border-brand-500"
        />
        <DraftCard context={context} draft={draft} anchor={anchor} />
      </>
    );
  }
  const boxes = draft.words.quads.map((quad) => context.toLocalBox(quad));
  return (
    <>
      <DraftWords boxes={boxes} />
      <DraftCard context={context} draft={draft} anchor={unionBox(boxes)} />
    </>
  );
}

function OpenComment({
  context,
  docId,
  note,
}: {
  context: PageOverlayContext;
  docId: string;
  note: CommentNote;
}) {
  const boxes = localBoxes(context, note);
  return (
    <>
      {note.kind !== 'note' && <OpenOutline boxes={boxes} />}
      <NoteCard context={context} docId={docId} note={note} anchor={unionBox(boxes)} />
    </>
  );
}

/** What this page has to draw, read from the stores once. */
function usePageComments(page: number, docId: string | null) {
  const commenting = useMarkupTool((state) => state.armed === 'comment');
  const storeDoc = useCommentsStore((state) => state.docId);
  const allNotes = useCommentsStore((state) => state.notes);
  const openId = useCommentsStore((state) => state.openId);
  const draft = useCommentsStore((state) => state.draft);
  const flash = useCommentsStore((state) => state.flash);
  const notes = useMemo(
    () => (storeDoc === docId ? allNotes.filter((note) => note.page === page) : []),
    [allNotes, page, docId, storeDoc]
  );
  const find = (id: string | undefined): CommentNote | null =>
    notes.find((note) => note.id === id) ?? null;
  return {
    commenting,
    notes,
    openId,
    open: find(openId ?? undefined),
    flash,
    flashed: find(flash?.id),
    draft: draft !== null && draft.docId === docId && draft.page === page ? draft : null,
  };
}

export function NoteLayer({ context }: { context: PageOverlayContext }) {
  const api = useViewerApi();
  const docId = api?.docId ?? null;
  const { commenting, notes, openId, open, flash, flashed, draft } = usePageComments(
    context.page,
    docId
  );
  if (docId === null) return null;
  return (
    <>
      {commenting && <CommentSurface context={context} docId={docId} />}
      {notes
        .filter((note) => note.kind === 'note')
        .map((note) => (
          <NoteIcon
            key={note.id}
            note={note}
            box={iconBoxAt(context, note.at)}
            open={note.id === openId}
          />
        ))}
      {flash !== null && flashed !== null && (
        <FlashRing boxes={localBoxes(context, flashed)} flash={flash} />
      )}
      {draft !== null && <DraftOnPage context={context} draft={draft} />}
      {open !== null && <OpenComment context={context} docId={docId} note={open} />}
    </>
  );
}
