/**
 * The panel's buttons, rendered from a list of actions rather than hard-wired
 * markup — a new page operation is a new entry in the panel's action array.
 */

import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { FIT_ITEM, FIT_ROW, TYPE } from '@renderer/components/panel';
import { pendingRequestFor, useOrganizeActionRequest } from './action-request';

export interface PanelAction {
  id: string;
  /** Plain-English verb the attorney reads, e.g. "Move to new file". */
  label: string;
  icon: LucideIcon;
  disabled: boolean;
  /** Red styling: this one throws pages away. */
  danger?: boolean;
  /** What it does and does not do, shown as the button's tooltip. */
  hint?: string;
  run(): void;
}

interface OrganizeToolbarProps {
  title: string;
  actions: readonly PanelAction[];
}

/**
 * Takes the keyboard when a shortcut (Ctrl+Shift+D, I, R) asked for this
 * button. The request is answered even when the button is dimmed (nothing
 * selected), so the focus never jumps here later, in the middle of other work.
 */
function useRequestedFocus(actionId: string, disabled: boolean) {
  const ref = useRef<HTMLButtonElement>(null);
  const pending = useOrganizeActionRequest((state) => pendingRequestFor(state, actionId));
  useEffect(() => {
    if (pending === 0 || ref.current === null) return;
    if (!disabled) ref.current.focus();
    useOrganizeActionRequest.getState().answer(pending);
  }, [disabled, pending]);
  return ref;
}

function ActionButton({ action }: { action: PanelAction }) {
  const Icon = action.icon;
  const ref = useRequestedFocus(action.id, action.disabled);
  return (
    <button
      ref={ref}
      type="button"
      disabled={action.disabled}
      title={action.hint}
      onClick={action.run}
      className={`${FIT_ITEM[2]} flex min-h-8 items-center gap-1.5 rounded-md border border-armory-border bg-armory-elevated px-2 py-1 text-left text-ui transition-colors duration-150 disabled:cursor-not-allowed font-medium disabled:opacity-(--opacity-disabled) ${
        action.danger === true
          ? 'text-text-secondary hover:border-danger hover:text-danger'
          : 'text-text-secondary hover:border-armory-border-strong hover:text-text-primary'
      }`}
    >
      <Icon size={14} aria-hidden className="shrink-0" />
      <span className="leading-snug">{action.label}</span>
    </button>
  );
}

export function OrganizeToolbar({ title, actions }: OrganizeToolbarProps) {
  return (
    <section className="flex flex-col gap-2 border-b border-armory-border px-4 py-3">
      <h3 className={TYPE.heading}>{title}</h3>
      {/* Two to a row while both names fit; a longer name takes the row, never two lines. */}
      <div className={FIT_ROW}>
        {actions.map((action) => (
          <ActionButton key={action.id} action={action} />
        ))}
      </div>
    </section>
  );
}
