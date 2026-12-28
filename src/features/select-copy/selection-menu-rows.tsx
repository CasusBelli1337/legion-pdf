/**
 * The presentational pieces of the selection menu, kept apart from the menu
 * itself so the menu is only wiring: what a row looks like, and what "still
 * working" looks like.
 *
 * A row's detail sits UNDER its label and wraps. Beside the label it was cut
 * to "CHECK CI…" at the menu's width, which is no warning at all.
 *
 * The pending row exists because a right-click on a long selection has to
 * read pages before it can say anything – a pulse and the page it is on is the
 * difference between "thinking" and "broken".
 */

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

const ROW =
  'flex w-full min-w-0 items-start gap-2 rounded px-2 py-1.5 text-left text-xs text-text-primary ' +
  'transition-colors duration-150 hover:bg-armory-interactive ' +
  'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

const DETAIL = 'block text-xs leading-snug break-words text-text-secondary';

export interface MenuRowProps {
  icon: LucideIcon;
  label: string;
  /** The cite exactly as it will be pasted. Set in the readout face, never clipped. */
  cite?: string | null;
  /** One whole sentence under the label: a count, a caution, or why the row is off. */
  note?: string | null;
  disabled: boolean;
  onSelect: () => void;
  /** Trailing control, e.g. the pencil that edits the cite prefix. */
  children?: ReactNode;
}

export function MenuRow(props: MenuRowProps) {
  const { icon: Icon, label, cite, note, disabled, onSelect, children } = props;
  return (
    <div className="flex items-start">
      <button type="button" className={ROW} disabled={disabled} onClick={onSelect}>
        <Icon size={13} aria-hidden className="mt-0.5 shrink-0 text-text-muted" />
        <span className="min-w-0 grow">
          <span className="block">{label}</span>
          {cite != null && <span className={`${DETAIL} font-mono`}>{cite}</span>}
          {note != null && <span className={DETAIL}>{note}</span>}
        </span>
      </button>
      {children}
    </div>
  );
}

export function PendingRow({ line }: { line: string }) {
  return (
    <span role="status" className="flex items-center gap-2 px-2 py-1.5 text-xs text-text-muted">
      <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-brand-500" />
      {line}
    </span>
  );
}

/** `tone` 'problem' for something that went wrong; 'plain' for a limit the attorney should know. */
export function NoticeRow({
  line,
  tone = 'problem',
}: {
  line: string;
  tone?: 'problem' | 'plain';
}) {
  const colour = tone === 'problem' ? 'text-danger' : 'text-text-secondary';
  return (
    <p
      role={tone === 'problem' ? 'alert' : 'note'}
      className={`px-2 py-1.5 text-xs leading-snug break-words ${colour}`}
    >
      {line}
    </p>
  );
}
