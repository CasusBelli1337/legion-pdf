/**
 * One comment in the panel: where it is, who wrote it and when, the words it
 * is about, its first lines; click it to go to the page, where it opens and
 * flashes. Edit and Delete work right here, without leaving the list. A reply
 * sits indented under the comment it answers.
 */

import { TYPE } from '@renderer/components/panel';
import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { CommentNote } from '@shared/types';
import { formatCommentDate } from '@shared/comment-order';
import { deleteComment, editComment } from './comment-actions';
import { EditableNote, IconTool } from './note-controls';
import { notePreview } from './note-format';
import { useNoteChange } from './use-note-change';

interface CommentRowProps {
  docId: string;
  note: CommentNote;
  /** 0 for a comment, 1+ for a reply. */
  depth: number;
  open: boolean;
  onShow(note: CommentNote): void;
}

function RowSummary({ note, onShow }: Pick<CommentRowProps, 'note' | 'onShow'>) {
  const date = formatCommentDate(note.modified ?? note.created);
  return (
    <button
      type="button"
      onClick={() => onShow(note)}
      title="Show this comment on the page"
      className="flex min-w-0 flex-1 flex-col gap-1 text-left"
    >
      <span className={`flex items-center gap-1.5 ${TYPE.help}`}>
        <span className="rounded bg-armory-interactive px-1.5 py-0.5 font-medium text-text-secondary">
          Page {note.page}
        </span>
        {note.replyTo !== null && <span>Reply</span>}
        <span className="truncate">{note.author === '' ? 'Unknown author' : note.author}</span>
      </span>
      {note.quote !== null && (
        <span className={`line-clamp-2 border-l-2 border-brand-500 pl-2 italic ${TYPE.body}`}>
          {notePreview(note.quote, 3, 120)}
        </span>
      )}
      <span className={TYPE.item}>
        {note.text.trim() === '' ? '(no note)' : notePreview(note.text)}
      </span>
      {date !== '' && <span className={TYPE.help}>{date}</span>}
    </button>
  );
}

export function CommentRow({ docId, note, depth, open, onShow }: CommentRowProps) {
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
      () => undefined
    );

  return (
    <li
      data-comment-row={note.id}
      style={{ paddingLeft: 16 + Math.min(depth, 3) * 16 }}
      className={`flex flex-col gap-2 border-b border-armory-border py-2.5 pr-4 ${
        open ? 'bg-armory-interactive' : 'hover:bg-armory-surface'
      }`}
    >
      <div className="flex items-start gap-2">
        <RowSummary note={note} onShow={onShow} />
        <div className="flex shrink-0 gap-0.5">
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
        </div>
      </div>
      <EditableNote draft={draft} setDraft={setDraft} save={save} change={change} />
    </li>
  );
}
