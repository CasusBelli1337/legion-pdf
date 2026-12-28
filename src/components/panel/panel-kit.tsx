/**
 * The building blocks every panel is laid out with (`panel-classes.ts` holds
 * the classes): the panel body, its sections and fields, the three buttons,
 * the checkbox row, the four kinds of message box, and the action bar that
 * stays at the foot of the pane.
 *
 * The action bar is the one place a panel's main button lives. It is pinned to
 * the foot of the pane, so at the smallest window the button is on screen
 * however long the form above it is, and it is in the same place in every
 * tool. Its first button is the primary one and fills the row; the others
 * follow it at their natural width.
 */

import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { BUTTON, CHECK, SPACE, TYPE, type ButtonKind } from './panel-classes';

/** A tool panel's scrolling content, with its action bar (if it has one) at the foot. */
export function PanelBody({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className={`${SPACE.panel} flex-1`}>{children}</div>
      {actions}
    </div>
  );
}

/** The bar at the foot of the pane: what is happening (status), then the buttons. */
export function PanelActions({ children, status }: { children?: ReactNode; status?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-armory-border bg-armory-surface px-4 py-3">
      {/* A long receipt scrolls inside the bar rather than pushing the form off the pane. */}
      {status !== undefined && (
        <div className="flex max-h-[40vh] flex-col gap-2 overflow-y-auto empty:hidden">
          {status}
        </div>
      )}
      {children !== undefined && (
        <div className="flex flex-wrap gap-2 [&>:first-child]:flex-1">{children}</div>
      )}
    </div>
  );
}

interface SectionProps {
  title?: string;
  help?: ReactNode;
  children?: ReactNode;
}

export function PanelSection({ title, help, children }: SectionProps) {
  return (
    <section className={SPACE.section}>
      {title !== undefined && <h3 className={TYPE.heading}>{title}</h3>}
      {help !== undefined && <p className={TYPE.help}>{help}</p>}
      {children}
    </section>
  );
}

/** Words that may hold a file path: a long one wraps instead of running out of the panel. */
export function PanelText({ children }: { children: ReactNode }) {
  return <p className={`${TYPE.body} break-words`}>{children}</p>;
}

export function HelpText({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  const look = `${TYPE.help} break-words`;
  return <p className={tone === 'error' ? `${look} text-danger` : look}>{children}</p>;
}

/** A control with its name over it, and a quiet line under it when there is more to say. */
export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={SPACE.field}>
      <span className={TYPE.label}>{label}</span>
      {children}
      {help !== undefined && <span className={TYPE.help}>{help}</span>}
    </label>
  );
}

interface ButtonProps {
  kind?: ButtonKind;
  icon?: LucideIcon;
  disabled?: boolean;
  title?: string;
  onClick(): void;
  children: ReactNode;
}

export function Button({
  kind = 'secondary',
  icon: Icon,
  disabled,
  title,
  onClick,
  children,
}: ButtonProps) {
  return (
    <button
      type="button"
      className={BUTTON[kind]}
      disabled={disabled === true}
      title={title}
      onClick={onClick}
    >
      {Icon !== undefined && <Icon size={14} aria-hidden />}
      {children}
    </button>
  );
}

interface CheckRowProps {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  /** A radio button instead of a checkbox; `name` groups the set. */
  radio?: { name: string };
  onChange(checked: boolean): void;
}

/** A checkbox (or radio button) with its words beside it and an optional quiet line under. */
export function CheckRow({ label, hint, checked, disabled, radio, onChange }: CheckRowProps) {
  return (
    <label className="flex cursor-pointer items-start gap-2 has-disabled:cursor-not-allowed">
      <input
        type={radio === undefined ? 'checkbox' : 'radio'}
        name={radio?.name}
        checked={checked}
        disabled={disabled === true}
        onChange={(event) => onChange(event.target.checked)}
        className={CHECK}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={TYPE.item}>{label}</span>
        {hint !== undefined && <span className={TYPE.help}>{hint}</span>}
      </span>
    </label>
  );
}

export type NoticeTone = 'note' | 'warning' | 'error' | 'success';

const NOTICE: Record<NoticeTone, { box: string; icon: LucideIcon; mark: string }> = {
  note: { box: 'border-armory-border', icon: Info, mark: 'text-text-muted' },
  warning: { box: 'border-warning/50', icon: TriangleAlert, mark: 'text-warning' },
  error: { box: 'border-danger/50', icon: CircleAlert, mark: 'text-danger' },
  success: { box: 'border-success/50', icon: CircleCheck, mark: 'text-success' },
};

interface NoticeProps {
  tone: NoticeTone;
  title?: string;
  children?: ReactNode;
  /** A button or link under the words: what to do about it. */
  action?: ReactNode;
}

/**
 * A box that tells the attorney something: a note, a warning, an error, or a
 * job done. Same shape for all four; the edge and the mark say which.
 */
export function Notice({ tone, title, children, action }: NoticeProps) {
  const look = NOTICE[tone];
  const Icon = look.icon;
  return (
    <div
      className={`flex items-start gap-2 rounded-md border bg-armory-elevated p-3 ${look.box}`}
      role={tone === 'error' ? 'alert' : undefined}
    >
      <Icon size={15} className={`mt-0.5 shrink-0 ${look.mark}`} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title !== undefined && <p className={TYPE.heading}>{title}</p>}
        {children !== undefined && <div className={`${TYPE.item} break-words`}>{children}</div>}
        {action !== undefined && <div className="mt-1 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
