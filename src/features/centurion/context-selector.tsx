/**
 * How much of the document goes to the model. Whole document is the default;
 * the page range exists for documents too large to send in one request, and the
 * current page is the quick "what am I looking at" case. Opened from the
 * header's context chip.
 */

import type { DocumentSession } from '@shared/types';
import { CHOICE, FIT_ROW, Notice, TYPE } from '@renderer/components/panel';
import { centurionReadsLine } from '@shared/centurion-reads';
import { contextLabel } from './ask-payload';
import type { ContextMode, ContextSelection } from './ask-payload';
import { useCenturionStore } from './centurion-store';

const MODES: readonly { id: ContextMode; label: string }[] = [
  { id: 'whole', label: 'Whole document' },
  { id: 'range', label: 'Pages' },
  { id: 'current', label: 'Current page' },
];

/** A first switch to "Pages" opens a usable window at the current page, not 1-1. */
const DEFAULT_RANGE_SPAN = 20;

interface PageInputProps {
  label: string;
  value: number;
  max: number;
  disabled: boolean;
  onChange(value: number): void;
}

function PageInput(props: PageInputProps) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-text-muted">
      {props.label}
      <input
        type="number"
        min={1}
        max={props.max}
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(Number(event.target.value))}
        className="h-7 w-16 rounded-md border border-armory-border bg-armory-base px-1.5 text-xs text-text-primary focus:border-armory-focus focus:outline-none disabled:text-text-muted"
      />
    </label>
  );
}

type RangeProps = Pick<ContextSelectorProps, 'session' | 'selection' | 'disabled'>;

function RangeInputs({ session, selection, disabled }: RangeProps) {
  const { setRange } = useCenturionStore.getState();
  const input = { max: session.pageCount, disabled };
  return (
    <div className="flex items-center gap-3">
      <PageInput
        label="From"
        value={selection.from}
        onChange={(value) => setRange(session.id, value, selection.to)}
        {...input}
      />
      <PageInput
        label="To"
        value={selection.to}
        onChange={(value) => setRange(session.id, selection.from, value)}
        {...input}
      />
    </div>
  );
}

interface ContextSelectorProps {
  session: DocumentSession;
  selection: ContextSelection;
  /** Who the pages go to. */
  provider: string;
  /** What of the document is NOT sent (pending redaction marks). */
  withheld: string | null;
  disabled: boolean;
}

export function ContextSelector(props: ContextSelectorProps) {
  const { session, selection, disabled } = props;
  const { setContextMode, setRange } = useCenturionStore.getState();

  function chooseMode(mode: ContextMode): void {
    if (mode === 'range' && selection.from === 1 && selection.to === 1) {
      const to = Math.min(selection.currentPage + DEFAULT_RANGE_SPAN - 1, session.pageCount);
      setRange(session.id, selection.currentPage, to);
    }
    setContextMode(session.id, mode);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={FIT_ROW}>
        {MODES.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            aria-pressed={selection.mode === option.id}
            onClick={() => chooseMode(option.id)}
            className={`${CHOICE.snug} disabled:text-text-muted ${
              selection.mode === option.id ? CHOICE.on : CHOICE.off
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {selection.mode === 'range' && (
        <RangeInputs session={session} selection={selection} disabled={disabled} />
      )}
      <p className={TYPE.help}>Sending {contextLabel(selection)}.</p>
      <p className={TYPE.help} data-centurion-reads>
        {centurionReadsLine(props.provider)}
      </p>
      {props.withheld !== null && <Notice tone="warning">{props.withheld}</Notice>}
    </div>
  );
}
