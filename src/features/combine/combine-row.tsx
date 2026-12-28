/**
 * One file in the combine list. Drag the row to reorder it, or use the arrows —
 * the arrows are there because a drag is hard to aim at with a trackpad, and an
 * exhibit set in the wrong order is a filing problem.
 */

import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react';
import { countOf } from '@shared/plural';
import { LongName } from '@renderer/components/long-name';
import { ICON_BUTTON, TYPE } from '@renderer/components/panel';
import type { CombineEntry } from './combine-list';

const SMALL_BUTTON = ICON_BUTTON;

interface CombineRowProps {
  entry: CombineEntry;
  position: number;
  /** True while a dragged row would land immediately above this one. */
  dropTarget: boolean;
  dragging: boolean;
  onDragStart(): void;
  onDragOver(): void;
  onDrop(): void;
  onDragEnd(): void;
  onNudge(direction: -1 | 1): void;
  onRemove(): void;
}

export function CombineRow({ entry, position, dropTarget, dragging, ...on }: CombineRowProps) {
  return (
    <li
      draggable
      data-combine-row={entry.label}
      onDragStart={on.onDragStart}
      onDragEnd={on.onDragEnd}
      onDragOver={(event) => {
        event.preventDefault();
        on.onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        on.onDrop();
      }}
      className={`@container flex items-start gap-1.5 rounded-md border bg-armory-elevated px-2 py-1.5 ${
        dragging ? 'border-brand-500 opacity-60' : 'border-armory-border'
      } ${dropTarget ? 'border-t-2 border-t-brand-400' : ''}`}
    >
      <GripVertical size={12} aria-hidden className="mt-1 shrink-0 cursor-grab text-text-muted" />
      <span className={`w-5 shrink-0 leading-5 tabular-nums ${TYPE.help}`}>{position}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={entry.label} className="flex">
          <LongName name={entry.label} place="pane" className={TYPE.item} />
        </span>
        <span className="flex items-center">
          <span className={`min-w-0 flex-1 ${TYPE.help}`}>
            {entry.kind}
            {entry.pageCount !== null && ` – ${countOf(entry.pageCount, 'page')}`}
          </span>
          <RowButtons label={entry.label} onNudge={on.onNudge} onRemove={on.onRemove} />
        </span>
      </span>
    </li>
  );
}

interface RowButtonsProps {
  label: string;
  onNudge(direction: -1 | 1): void;
  onRemove(): void;
}

function RowButtons({ label, onNudge, onRemove }: RowButtonsProps) {
  return (
    <>
      <button
        type="button"
        aria-label={`Move up: ${label}`}
        onClick={() => onNudge(-1)}
        className={`${SMALL_BUTTON} hover:text-text-primary`}
      >
        <ArrowUp size={12} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Move down: ${label}`}
        onClick={() => onNudge(1)}
        className={`${SMALL_BUTTON} hover:text-text-primary`}
      >
        <ArrowDown size={12} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className={`${SMALL_BUTTON} hover:text-danger`}
      >
        <X size={12} aria-hidden />
      </button>
    </>
  );
}
