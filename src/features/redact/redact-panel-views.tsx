/**
 * The redaction panel's presentational pieces. Armory tokens only — no
 * hardcoded colours, no emojis. Movement is mandatory: while a run is going the
 * pulse, the bar and the page counter all move together (UI golden rules 2/7).
 */

import { Trash2 } from 'lucide-react';
import {
  Button,
  CheckRow,
  ICON_BUTTON,
  INPUT,
  Notice,
  PanelText,
  ROW,
  TYPE,
  Working,
} from '@renderer/components/panel';
import { groupMarks } from '@shared/redaction-count';
import type { ProgressEvent, RedactionBox } from '@shared/types';
import { markLabel, percentComplete, progressLabel } from './redact-messages';
import { hiddenSuffix } from './search-findings';
import { isPlainKey } from '@renderer/lib/keys';

export function PanelNotice({ children }: { children: string }) {
  return <PanelText>{children}</PanelText>;
}

export function StatusLine({ label, tone }: { label: string; tone: 'idle' | 'busy' | 'done' }) {
  const dot = {
    idle: 'bg-text-muted',
    busy: 'animate-pulse bg-brand-500',
    done: 'bg-status-operational',
  }[tone];
  return (
    <div className="flex items-center gap-2" data-working={tone === 'busy' || undefined}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span className={TYPE.item}>{label}</span>
    </div>
  );
}

interface ActionButtonProps {
  label: string;
  onClick(): void;
  disabled?: boolean;
  variant?: 'primary' | 'danger' | 'quiet';
}

const KIND = { primary: 'primary', danger: 'danger', quiet: 'secondary' } as const;

export function ActionButton({ label, onClick, disabled, variant = 'primary' }: ActionButtonProps) {
  return (
    <Button kind={KIND[variant]} disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return <Notice tone="error">{message}</Notice>;
}

export function WarningNotice({ children }: { children: string }) {
  return <Notice tone="warning">{children}</Notice>;
}

export function RunProgress({ event }: { event: ProgressEvent | null }) {
  return <Working phase={progressLabel(event)} percent={percentComplete(event)} />;
}

export function CheckboxRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange(next: boolean): void;
  disabled?: boolean;
}) {
  return (
    <CheckRow label={label} hint={hint} checked={checked} disabled={disabled} onChange={onChange} />
  );
}

interface MarkListProps {
  marks: readonly RedactionBox[];
  selectedId: string | null;
  onSelect(id: string): void;
  /** Every box of the mark: an instance over two lines is one row and goes whole. */
  onRemove(ids: readonly string[]): void;
  disabled: boolean;
}

interface MarkRowProps extends Omit<MarkListProps, 'marks'> {
  mark: RedactionBox;
  /** Every box the mark is drawn as, `mark` first. */
  boxes: readonly RedactionBox[];
}

function MarkRow({ mark, boxes, selectedId, onSelect, onRemove, disabled }: MarkRowProps) {
  const isSelected = boxes.some((box) => box.id === selectedId);
  return (
    <li className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onSelect(mark.id)}
        className={`${ROW.base} ${isSelected ? ROW.on : ROW.off}`}
      >
        {markLabel(mark.page, mark.sourceMatch?.text) + hiddenSuffix(mark.sourceMatch)}
      </button>
      <button
        type="button"
        aria-label={`Delete the mark on page ${mark.page}`}
        disabled={disabled}
        onClick={() => onRemove(boxes.map((box) => box.id))}
        className={`${ICON_BUTTON} hover:text-danger`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

/** Every mark, once however many lines it runs over. More than five scroll, not push the panel down. */
export function MarkList({ marks, ...row }: MarkListProps) {
  if (marks.length === 0) return null;
  return (
    <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto pr-1">
      {groupMarks(marks).flatMap((boxes) =>
        boxes
          .slice(0, 1)
          .map((mark) => <MarkRow key={mark.id} mark={mark} boxes={boxes} {...row} />)
      )}
    </ul>
  );
}

interface SearchBoxProps {
  query: string;
  onQuery(value: string): void;
  onSearch(): void;
  searching: boolean;
  disabled: boolean;
}

export function SearchBox({ query, onQuery, onSearch, searching, disabled }: SearchBoxProps) {
  return (
    <div className="flex gap-2">
      <input
        type="search"
        value={query}
        placeholder="Find a term to mark"
        disabled={disabled}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (isPlainKey(event, 'Enter')) onSearch();
        }}
        className={`${INPUT} flex-1`}
      />
      <ActionButton
        label={searching ? 'Searching' : 'Find'}
        variant="quiet"
        disabled={disabled || searching || query.trim().length === 0}
        onClick={onSearch}
      />
    </div>
  );
}
