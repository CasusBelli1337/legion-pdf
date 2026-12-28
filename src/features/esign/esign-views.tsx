/**
 * Small shared controls for the E-Sign panel, on the shared panel kit
 * (`components/panel`) like every other panel.
 */

import { Trash2 } from 'lucide-react';
import { BUTTON, ICON_BUTTON } from '@renderer/components/panel';

export function TrashButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`${ICON_BUTTON} hover:text-danger`}
    >
      <Trash2 size={14} aria-hidden />
    </button>
  );
}

interface BusyButtonProps {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled?: boolean;
  onClick(): void;
}

/** The primary action button, with movement while its work is in flight. */
export function BusyButton({ label, busyLabel, busy, disabled, onClick }: BusyButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled === true}
      className={BUTTON.primary}
    >
      {busy && (
        <span
          data-working
          className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand-500"
          aria-hidden
        />
      )}
      {busy ? busyLabel : label}
    </button>
  );
}
