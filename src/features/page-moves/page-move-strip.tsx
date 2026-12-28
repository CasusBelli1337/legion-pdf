/**
 * The strip above the page that says pending work went away with a page
 * operation. It pushes the page down and never covers it, and stays until the
 * attorney puts it away.
 */

import { AlertTriangle } from 'lucide-react';
import { BUTTON } from '@renderer/components/panel';
import { useActiveSession } from '@renderer/app/store';
import { usePageMoveNotes } from './notes-store';

const NONE: readonly string[] = [];

export function PageMoveStrip() {
  const session = useActiveSession();
  const notes = usePageMoveNotes((state) =>
    session === null ? NONE : (state.notes[session.id] ?? NONE)
  );
  const dismiss = usePageMoveNotes((state) => state.dismiss);
  if (session === null || notes.length === 0) return null;
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 border-b border-warning/40 bg-armory-elevated px-4 py-2"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-ui text-text-primary">
        {notes.map((note, index) => (
          <p key={`${index}-${note}`}>{note}</p>
        ))}
      </div>
      <button type="button" onClick={() => dismiss(session.id)} className={BUTTON.secondary}>
        Got it
      </button>
    </div>
  );
}
