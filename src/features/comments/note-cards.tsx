/**
 * The two cards that open on the page beside a comment: the new note being
 * written (where the attorney clicked, or under the words he selected), and an
 * existing comment opened to read, edit or delete. Both sit inside the page –
 * they move with it as it scrolls – beside a note icon, or just below marked
 * words so the words stay readable.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import type { CommentNote } from '@shared/types';
import { formatCommentDate } from '@shared/comment-order';
import type { Box, PageOverlayContext } from '@renderer/components/viewer';
import { isToolLocked } from '@renderer/app/shell/tool-lock';
import { disarmMarkupTool } from '../markup/markup-tool';
import { addCommentAt, addWordsCommentAt, deleteComment, editComment } from './comment-actions';
import { currentCommentAuthor, effectiveAuthor, useCommentAuthorSetting } from './comment-author';
import { cancelDraft, openNote, setDraftText, useCommentsStore } from './comments-store';
import type { CommentDraft } from './comments-store';
import { EditableNote, IconTool } from './note-controls';
import { NoteEditor } from './note-editor';
import { notePreview, placeBelow, placeBeside } from './note-format';
import { useNoteChange } from './use-note-change';

const CARD_WIDTH = 288;
/** Room the card needs, for keeping it on the page; a quote line makes it taller. */
const CARD_HEIGHT = { plain: 196, quoted: 236 };

const CARD =
  'pointer-events-auto absolute z-10 flex flex-col gap-2 rounded-md border border-armory-border ' +
  'bg-armory-elevated p-2.5 shadow-glow';

export type CardPlacement = 'beside' | 'below';

interface CardShellProps {
  context: PageOverlayContext;
  anchor: Box;
  placement: CardPlacement;
  quoted: boolean;
  label: string;
  children: ReactNode;
}

function CardShell({ context, anchor, placement, quoted, label, children }: CardShellProps) {
  const page = { width: context.rect.width, height: context.rect.height };
  const size = { width: CARD_WIDTH, height: quoted ? CARD_HEIGHT.quoted : CARD_HEIGHT.plain };
  const { left, top } = (placement === 'below' ? placeBelow : placeBeside)(anchor, size, page);
  return (
    <div
      role="dialog"
      aria-label={label}
      onMouseDown={(event) => event.stopPropagation()}
      style={{ left, top, width: CARD_WIDTH }}
      className={CARD}
    >
      {children}
    </div>
  );
}

/** The selected words a comment is about, as a short quotation. */
function Quote({ text }: { text: string }) {
  return (
    <p
      title={text}
      className="line-clamp-2 border-l-2 border-brand-500 pl-2 text-xs italic leading-relaxed text-text-secondary"
    >
      {notePreview(text, 4, 160)}
    </p>
  );
}

interface DraftCardProps {
  context: PageOverlayContext;
  draft: CommentDraft;
  anchor: Box;
}

export function DraftCard({ context, draft, anchor }: DraftCardProps) {
  const text = useCommentsStore((state) => state.draftText);
  const author = effectiveAuthor(useCommentAuthorSetting());
  const change = useNoteChange();
  const { words } = draft;

  const save = (): void => {
    const signed = { page: draft.page, text, author: currentCommentAuthor() };
    const work =
      words === undefined
        ? () => addCommentAt(draft.docId, { ...signed, at: draft.at })
        : () => addWordsCommentAt(draft.docId, { ...signed, ...words });
    change.settle(work, () => {
      cancelDraft();
      // One note per click with the Comment tool, unless the attorney locked it on.
      if (words === undefined && !isToolLocked('comment')) disarmMarkupTool();
    });
  };

  return (
    <CardShell
      context={context}
      anchor={anchor}
      placement={words === undefined ? 'beside' : 'below'}
      quoted={words !== undefined}
      label="New comment"
    >
      <p className="text-xs text-text-secondary">
        New comment on page {draft.page}, as <span className="text-text-primary">{author}</span>
      </p>
      {words !== undefined && <Quote text={words.quote} />}
      <NoteEditor
        label="Comment text"
        value={text}
        onChange={setDraftText}
        onSave={save}
        onCancel={cancelDraft}
        busy={change.busy}
        problem={change.problem}
      />
    </CardShell>
  );
}

function NoteHeading({ note, children }: { note: CommentNote; children: ReactNode }) {
  const date = formatCommentDate(note.modified ?? note.created);
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-text-primary">
          {note.author === '' ? 'Comment' : note.author}
        </p>
        <p className="text-xs text-text-muted">
          Page {note.page}
          {date === '' ? '' : ` – ${date}`}
        </p>
      </div>
      <div className="flex shrink-0 gap-0.5">{children}</div>
    </div>
  );
}

interface NoteCardProps {
  context: PageOverlayContext;
  docId: string;
  note: CommentNote;
  anchor: Box;
}

export function NoteCard({ context, docId, note, anchor }: NoteCardProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const change = useNoteChange();
  const save = (text: string): void =>
    change.settle(
      () => editComment(docId, note, text),
      () => setDraft(null)
    );
  const remove = (): void =>
    change.settle(
      () => deleteComment(docId, note),
      () => openNote(null)
    );

  return (
    <CardShell
      context={context}
      anchor={anchor}
      placement={note.kind === 'note' ? 'beside' : 'below'}
      quoted={note.quote !== null}
      label="Comment"
    >
      <NoteHeading note={note}>
        {note.editable && (
          <IconTool
            icon={Pencil}
            label="Edit this comment"
            disabled={change.busy || draft !== null}
            onClick={() => setDraft(note.text)}
          />
        )}
        <IconTool
          icon={Trash2}
          label="Delete this comment"
          disabled={change.busy}
          onClick={remove}
        />
        <IconTool icon={X} label="Close (Esc)" onClick={() => openNote(null)} />
      </NoteHeading>
      {note.quote !== null && <Quote text={note.quote} />}
      <EditableNote draft={draft} setDraft={setDraft} save={save} change={change}>
        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-text-primary">
          {note.text === '' ? '(no note)' : note.text}
        </p>
      </EditableNote>
    </CardShell>
  );
}
