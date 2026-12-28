/**
 * One button on the quick-tools bar: an icon that names itself on hover and on
 * keyboard focus (the app's tooltip layer, to its right and kept inside the
 * window), stays pressed while its tool is on, and wears a small lock while its
 * tool is kept on.
 */

import { useId } from 'react';
import { Lock } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** The lock on a kept-on tool, as the footer line wears it. */
export function ToolLockMark({ className = '' }: { className?: string }) {
  return <Lock size={9} strokeWidth={2.75} aria-hidden className={className} />;
}

/**
 * The lock as a badge on the corner of a kept-on tool's button (which must be
 * `relative`). On the corner, not beside the label, so locking a toolbar
 * button never makes it wider and nudges its neighbours along.
 */
export function ToolLockBadge() {
  return (
    <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-armory-border-strong bg-armory-elevated text-brand-400">
      <ToolLockMark />
    </span>
  );
}

interface QuickButtonProps {
  label: string;
  hint: string;
  /** The `aria-keyshortcuts` of the key the hint names (shortcuts.ts builds both). */
  keyshortcuts?: string;
  icon: LucideIcon;
  isOn: boolean;
  /** A third tooltip line: how to keep the tool on, or that it is being kept on. */
  lockNote?: string;
  locked?: boolean;
  /**
   * The id of the panel this button opens and shuts. Such a button is a
   * disclosure (aria-expanded), not a toggle (aria-pressed).
   */
  expands?: string;
  onClick(event: { detail: number; shiftKey: boolean }): void;
  onDoubleClick?(): void;
}

/** A tool is pressed or not; a button that opens a panel is expanded or not. */
function stateAria(isOn: boolean, expands: string | undefined) {
  if (expands === undefined) return { 'aria-pressed': isOn };
  return { 'aria-expanded': isOn, 'aria-controls': isOn ? expands : undefined };
}

/** What a screen reader hears after the name: the tooltip's lines. */
function description(hint: string, lockNote: string | undefined): string {
  return lockNote === undefined ? hint : `${hint}. ${lockNote}.`;
}

export function QuickButton(props: QuickButtonProps) {
  const { label, hint, icon: Icon, isOn, lockNote, locked = false, expands } = props;
  const describedBy = useId();
  return (
    <button
      type="button"
      onClick={props.onClick}
      onDoubleClick={props.onDoubleClick}
      data-tip-title={label}
      data-tip={lockNote === undefined ? hint : `${hint}\n${lockNote}`}
      data-tip-side="right"
      aria-label={locked ? `${label} – kept on` : label}
      aria-keyshortcuts={props.keyshortcuts}
      {...stateAria(isOn, expands)}
      aria-describedby={describedBy}
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${
        isOn
          ? 'bg-brand-700 text-text-on-brand'
          : 'text-text-secondary hover:bg-armory-interactive hover:text-text-primary'
      }`}
    >
      <Icon size={18} aria-hidden />
      {locked && <ToolLockBadge />}
      {/* The tooltip only shows on hover or keyboard focus; a screen reader
          gets the same words from here every time. */}
      <span id={describedBy} className="sr-only">
        {description(hint, lockNote)}
      </span>
    </button>
  );
}
