/**
 * A row of choices that behaves as ONE radio group from the keyboard, the way
 * the operating system's own radio buttons do: a single tab stop, the arrow
 * keys move to the next choice and pick it, Home and End jump to the ends.
 * Without it every face and every topic in Send feedback was its own tab stop.
 */

import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { isPlainKey } from './keys';

const STEP: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** Where a key moves from choice `from` of `count`, wrapping; null for any other key. */
export function radioKeyTarget(key: string, from: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  const step = STEP[key];
  if (step === undefined) return null;
  return (from + step + count) % count;
}

/** The one choice in the tab order: the picked one, or the first while none is. */
export function radioTabStop(selected: number): number {
  return selected >= 0 ? selected : 0;
}

export interface RadioState {
  role: 'radio';
  'aria-checked': boolean;
  tabIndex: 0 | -1;
}

/** What choice `index` says about itself while choice `selected` is picked (-1: none). */
export function radioState(index: number, selected: number): RadioState {
  return {
    role: 'radio',
    'aria-checked': index === selected,
    tabIndex: index === radioTabStop(selected) ? 0 : -1,
  };
}

export interface RadioProps extends RadioState {
  ref(element: HTMLButtonElement | null): void;
  onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void;
}

/**
 * Props for each choice. `select` is called only for a different choice, so a
 * store that toggles on a repeat pick (click again to clear) is never cleared
 * by Home on the choice already picked.
 */
export function useRovingRadio(
  count: number,
  selected: number,
  select: (index: number) => void
): (index: number) => RadioProps {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  return (index) => ({
    ref: (element) => {
      buttons.current[index] = element;
    },
    ...radioState(index, selected),
    onKeyDown: (event) => {
      if (!isPlainKey(event, event.key)) return;
      const target = radioKeyTarget(event.key, index, count);
      if (target === null) return;
      event.preventDefault();
      if (target !== selected) select(target);
      buttons.current[target]?.focus();
    },
  });
}
