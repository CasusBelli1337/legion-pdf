/**
 * The one text box every comment is written in — the new note on the page,
 * an edit in its popover, an edit in the panel. Ctrl+Enter (or Save) keeps it,
 * Esc (or Cancel) drops it; Esc is handled here so it cancels only the typing,
 * not whatever else Esc would close.
 */

import { keyLabel } from '@shared/platform';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { isCommandKey, isPlainKey } from '@renderer/lib/keys';

interface NoteEditorProps {
  value: string;
  onChange(value: string): void;
  onSave(): void;
  onCancel(): void;
  /** Disables Save while the change is in flight. */
  busy?: boolean;
  /** Why the last save did not land, shown under the box. */
  problem?: string | null;
  label: string;
}

const BOX =
  'min-h-20 w-full resize-y rounded-md border border-armory-border bg-armory-base p-2 text-xs ' +
  'leading-relaxed text-text-primary outline-none focus:border-armory-focus';

const SAVE =
  'rounded-md bg-brand-700 px-2.5 py-1 text-xs font-medium text-text-on-brand transition-colors ' +
  'duration-150 hover:bg-brand-600 disabled:bg-armory-interactive ' +
  'disabled:text-text-muted';

const CANCEL =
  'rounded-md border border-armory-border-strong px-2.5 py-1 text-xs text-text-secondary ' +
  'transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary';

export function NoteEditor(props: NoteEditorProps) {
  const { value, onChange, onSave, onCancel, busy = false, problem = null, label } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = value.trim() === '';

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (isPlainKey(event, 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (isCommandKey(event, 'Enter')) {
      event.preventDefault();
      if (!empty && !busy) onSave();
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={box}
        aria-label={label}
        value={value}
        placeholder="Type your comment"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={BOX}
      />
      {problem !== null && <p className="text-xs text-danger">{problem}</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="flex flex-col text-xs leading-tight text-text-muted">
          <span>{keyLabel('Ctrl+Enter')} to save</span>
          <span>Esc to cancel</span>
        </span>
        <div className="flex gap-1.5">
          <button type="button" onClick={onCancel} className={CANCEL}>
            Cancel
          </button>
          <button type="button" onClick={onSave} disabled={empty || busy} className={SAVE}>
            {busy ? 'Saving' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
