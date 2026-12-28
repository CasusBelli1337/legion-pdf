/**
 * The stamping panels' form controls and status strip, also used by E-Sign,
 * Export and the signature tab. Each is a thin name over the shared panel kit
 * (`components/panel`), so these panels look and size exactly like every
 * other – and every control is labeled in the words an attorney would use, not
 * the words the PDF spec would.
 */

import type { ReactNode } from 'react';
import type { ProgressEvent } from '@shared/types';
import {
  Button,
  CheckRow,
  CHOICE,
  FIT_ITEM,
  FIT_ROW,
  Field as KitField,
  HelpText,
  INPUT,
  Notice,
  PageWorking,
  PanelActions,
  PanelSection,
  PanelText,
} from '@renderer/components/panel';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <PanelSection title={title}>{children}</PanelSection>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <PanelText>{children}</PanelText>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <KitField label={label}>{children}</KitField>;
}

interface TextFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  mono?: boolean;
  onChange(value: string): void;
}

export function TextField({ label, value, placeholder, mono, onChange }: TextFieldProps) {
  return (
    <Field label={label}>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={`${INPUT} ${mono === true ? 'font-mono' : ''}`}
      />
    </Field>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange(value: number): void;
}

export function NumberField({ label, value, min, max, step, onChange }: NumberFieldProps) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step ?? 1}
        onChange={(event) => onChange(Number(event.target.value))}
        className={`${INPUT} tabular-nums`}
      />
    </Field>
  );
}

interface RangeFieldProps {
  pageCount: number;
  value: string;
  error: string | null;
  /** What happens when the range is good, e.g. "20 pages will be numbered." */
  note: string;
  onChange(value: string): void;
}

/** The page-range box every stamping section carries, with its own verdict. */
export function RangeField({ pageCount, value, error, note, onChange }: RangeFieldProps) {
  return (
    <Field label={`Pages (of ${pageCount})`}>
      <input
        value={value}
        placeholder="all, or 1-30, 45"
        onChange={(event) => onChange(event.target.value)}
        className={INPUT}
      />
      {error === null ? <HelpText>{note}</HelpText> : <HelpText tone="error">{error}</HelpText>}
    </Field>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
}

/**
 * Three choices (left, center, right) share a row; any other count goes two by
 * two. A choice whose words do not fit its share takes a row of its own
 * (FIT_ROW) rather than wrapping onto a second line.
 */
export function ChoiceField<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  const item = FIT_ITEM[options.length === 3 ? 3 : 2];
  return (
    <Field label={label}>
      <div className={FIT_ROW}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`${CHOICE.base} ${item} ${option.value === value ? CHOICE.on : CHOICE.off}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
}

export function Toggle({ label, checked, onChange }: ToggleProps) {
  return <CheckRow label={label} checked={checked} onChange={onChange} />;
}

interface ActionButtonProps {
  label: string;
  onClick(): void;
  disabled?: boolean;
  variant?: 'primary' | 'quiet';
}

export function ActionButton({ label, onClick, disabled, variant = 'primary' }: ActionButtonProps) {
  return (
    <Button
      kind={variant === 'primary' ? 'primary' : 'secondary'}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

export function Problem({ message }: { message: string }) {
  return <Notice tone="error">{message}</Notice>;
}

/** A standing warning that is not an error — "this covers, it does not destroy". */
export function Caution({ children }: { children: ReactNode }) {
  return <Notice tone="warning">{children}</Notice>;
}

export function Receipt({ message }: { message: string }) {
  return <Notice tone="success">{message}</Notice>;
}

/**
 * Movement, always: the phase, the live page count, and a bar that fills –
 * then, once the pages are done, the named phase ("Writing the file…") over
 * a moving bar with no number.
 */
export function Working({ label, progress }: { label: string; progress: ProgressEvent | null }) {
  return <PageWorking label={label} progress={progress} />;
}

interface RunStatusProps {
  busy: string | null;
  progress: ProgressEvent | null;
  error: string | null;
  receipt: string | null;
}

/** The one status strip every stamping panel shows: problem, movement, receipt. */
export function RunStatus({ busy, progress, error, receipt }: RunStatusProps) {
  if (error === null && busy === null && receipt === null) return null;
  return (
    <>
      {error !== null && <Problem message={error} />}
      {busy !== null && <Working label={busy} progress={progress} />}
      {receipt !== null && <Receipt message={receipt} />}
    </>
  );
}

interface StampActionsProps {
  runner: RunStatusProps & { dismiss(): void };
  /** Why the button is off (a bad page range), shown beside it rather than up the form. */
  blocked?: string | null;
  /** The section's main button first; it fills the row. */
  children: ReactNode;
}

/**
 * A stamping section's action bar, pinned to the foot of the pane: the run's
 * problem, movement or receipt, then the section's button – and "Clear" once
 * there is a receipt or a problem to put away.
 */
export function StampActions({ runner, blocked = null, children }: StampActionsProps) {
  const settled = runner.receipt !== null || runner.error !== null;
  const status = (
    <>
      {blocked !== null && <Problem message={blocked} />}
      <RunStatus {...runner} />
    </>
  );
  return (
    <PanelActions status={status}>
      {children}
      {settled && runner.busy === null && (
        <Button kind="secondary" onClick={runner.dismiss}>
          Clear
        </Button>
      )}
    </PanelActions>
  );
}
