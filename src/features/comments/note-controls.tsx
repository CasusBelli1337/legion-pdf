/**
 * The pieces a note's card and its panel row share: the small icon buttons,
 * and the switch between reading a note and editing it.
 */

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { NoteEditor } from './note-editor';
import type { NoteChange } from './use-note-change';

const TOOL =
  'flex h-6 w-6 items-center justify-center rounded text-text-muted transition-colors ' +
  'duration-150 hover:bg-armory-interactive hover:text-text-primary ' +
  'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

interface IconToolProps {
  icon: LucideIcon;
  label: string;
  onClick(): void;
  disabled?: boolean;
}

export function IconTool({ icon: Icon, label, onClick, disabled = false }: IconToolProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={TOOL}
    >
      <Icon size={13} aria-hidden />
    </button>
  );
}

interface EditableNoteProps {
  /** The text being edited, or null while the note is only being read. */
  draft: string | null;
  setDraft(value: string | null): void;
  save(text: string): void;
  change: NoteChange;
  /** What shows while the note is not being edited (may be nothing). */
  children?: ReactNode;
}

/** The read view or the editor, plus why the last change did not land. */
export function EditableNote({ draft, setDraft, save, change, children }: EditableNoteProps) {
  if (draft !== null) {
    return (
      <NoteEditor
        label="Edit comment text"
        value={draft}
        onChange={setDraft}
        onSave={() => save(draft)}
        onCancel={() => setDraft(null)}
        busy={change.busy}
        problem={change.problem}
      />
    );
  }
  return (
    <>
      {children}
      {change.problem !== null && <p className="text-xs text-danger">{change.problem}</p>}
    </>
  );
}
