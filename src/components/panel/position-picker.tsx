/**
 * Where a mark goes, chosen on a little drawing of the page: each place on
 * offer sits where it really is (Bates corners in the corners, an exhibit
 * stamp's "Bottom center" at the foot, a slip sheet's label in the middle).
 * One picker for every stamp that has a position, so they all work alike.
 *
 * One radio group from the keyboard: a single tab stop, the arrows move across
 * the page the way they point, Home and End go to the first and last place.
 */

import { useId, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { SPACE, TYPE } from './panel-classes';
import { SPOTS, spotAlignment, spotKeyTarget, type Spot } from './position-grid';
import { isPlainKey } from '@renderer/lib/keys';

export interface PositionOption<T extends string> {
  value: T;
  spot: Spot;
  /** The place in words, read out and shown beside the drawing: "Bottom right". */
  label: string;
}

interface PositionPickerProps<T extends string> {
  label: string;
  value: T;
  options: readonly PositionOption<T>[];
  onChange(value: T): void;
}

const CELL =
  'flex rounded-sm p-1 transition-colors duration-150 hover:bg-armory-interactive ' +
  'focus-visible:outline-2 focus-visible:outline-armory-focus';

interface SpotButtonProps {
  spot: Spot;
  label: string;
  on: boolean;
  register(element: HTMLButtonElement | null): void;
  onPick(): void;
  onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void;
}

function SpotButton({ spot, label, on, register, onPick, onKeyDown }: SpotButtonProps) {
  return (
    <button
      ref={register}
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={label}
      tabIndex={on ? 0 : -1}
      onClick={onPick}
      onKeyDown={onKeyDown}
      className={`${CELL} ${spotAlignment(spot)} ${on ? 'bg-armory-interactive ring-1 ring-brand-400' : ''}`}
    >
      <span
        aria-hidden
        className={`h-2 w-5 rounded-[1px] ${on ? 'bg-brand-600' : 'bg-armory-border-strong'}`}
      />
    </button>
  );
}

interface DrawingProps<T extends string> {
  labelId: string;
  value: T | undefined;
  options: readonly PositionOption<T>[];
  onChange(value: T): void;
}

/** The little page, three by three, with each place on offer in its own cell. */
function PageDrawing<T extends string>({ labelId, value, options, onChange }: DrawingProps<T>) {
  const buttons = useRef(new Map<Spot, HTMLButtonElement>());
  const offered = options.map((option) => option.spot);

  const move = (event: KeyboardEvent<HTMLButtonElement>, from: Spot): void => {
    if (!isPlainKey(event, event.key)) return;
    const target = options.find(
      (option) => option.spot === spotKeyTarget(event.key, from, offered)
    );
    if (target === undefined) return;
    event.preventDefault();
    if (target.value !== value) onChange(target.value);
    buttons.current.get(target.spot)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="grid h-31 w-24 shrink-0 grid-cols-3 grid-rows-3 gap-0.5 rounded-sm border border-armory-border-strong bg-armory-base p-1"
    >
      {SPOTS.map((spot) => {
        const option = options.find((candidate) => candidate.spot === spot);
        if (option === undefined) return <span key={spot} aria-hidden />;
        return (
          <SpotButton
            key={spot}
            spot={spot}
            label={option.label}
            on={option.value === value}
            register={(element) => {
              if (element === null) buttons.current.delete(spot);
              else buttons.current.set(spot, element);
            }}
            onPick={() => onChange(option.value)}
            onKeyDown={(event) => move(event, spot)}
          />
        );
      })}
    </div>
  );
}

export function PositionPicker<T extends string>({
  label,
  value,
  options,
  onChange,
}: PositionPickerProps<T>) {
  const labelId = useId();
  const chosen = options.find((option) => option.value === value) ?? options[0];
  return (
    <div className={SPACE.field}>
      <span id={labelId} className={TYPE.label}>
        {label}
      </span>
      <div className="flex items-center gap-3">
        <PageDrawing
          labelId={labelId}
          value={chosen?.value}
          options={options}
          onChange={onChange}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={TYPE.item}>{chosen?.label}</span>
          <span className={TYPE.help}>Click where it should go on the page.</span>
        </span>
      </div>
    </div>
  );
}
