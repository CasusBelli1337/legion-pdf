/**
 * Which tools the attorney keeps on the quick-tools bar, in what order, and
 * whether the bar is showing at all – remembered across restarts (UI golden
 * rule 4). A stored list is never trusted: ids this build does not know are
 * dropped, repeats are dropped, and anything unreadable means "as shipped", so
 * an older or hand-edited entry can never break the bar.
 */

import { create } from 'zustand';
import {
  field,
  persistedSetting,
  storedFields,
  type PersistedSetting,
  type StorageLike,
} from '@renderer/lib/persisted-settings';
import { CHOOSABLE_IDS, DEFAULT_QUICK_IDS } from './quick-tools-choices';

export interface QuickLayout {
  ids: readonly string[];
  hidden: boolean;
}

/**
 * The bar as shipped before a saved layout said which shipped bar it was saved
 * over. An entry without `shipped` was saved over this one.
 */
export const FIRST_SHIPPED_IDS: readonly string[] = [
  'highlight',
  'comment',
  'add-text',
  'signature',
  'exhibit',
  'redact',
  'scrub',
];

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : null;

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * A layout is also saved when the attorney only hid the bar, or put it back by
 * hand, so ids equal to the bar as shipped at the time are not a choice: that
 * attorney gets today's shipped bar, new buttons included. Anything else is a
 * choice and is left as it is.
 */
export function parseQuickLayout(
  raw: unknown,
  known: readonly string[],
  defaults: readonly string[]
): QuickLayout {
  const fields = storedFields(raw);
  const stored = strings(fields['ids']);
  const shippedThen = strings(fields['shipped']) ?? FIRST_SHIPPED_IDS;
  const isAsShipped = stored === null || sameIds(stored, shippedThen);
  const ids = isAsShipped ? [...defaults] : [...new Set(stored.filter((id) => known.includes(id)))];
  return { ids, hidden: field.flag(fields, 'hidden', false) };
}

/** Centurion sits by itself at the foot of the bar as shipped. */
const LAST_ID = 'centurion';

/** Ticks a tool on – at the end of the bar, but above Centurion's place at its foot – or off. */
export function toggleId(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((item) => item !== id);
  return ids.at(-1) === LAST_ID ? [...ids.slice(0, -1), id, LAST_ID] : [...ids, id];
}

/** Moves `id` to `toIndex`, clamped to the bar. An id not on the bar changes nothing. */
export function moveId(ids: readonly string[], id: string, toIndex: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const rest = ids.filter((item) => item !== id);
  const to = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}

interface QuickLayoutState extends QuickLayout {
  toggle(id: string): void;
  move(id: string, toIndex: number): void;
  setHidden(hidden: boolean): void;
  reset(): void;
}

export function quickLayoutSetting(storage?: StorageLike | null): PersistedSetting<QuickLayout> {
  const setting = persistedSetting<QuickLayout & { shipped?: readonly string[] }>(
    'quick-tools',
    1,
    (raw) => parseQuickLayout(raw, CHOOSABLE_IDS, DEFAULT_QUICK_IDS),
    storage
  );
  return {
    ...setting,
    write: (layout) => setting.write({ ...layout, shipped: DEFAULT_QUICK_IDS }),
  };
}

export function createQuickLayoutStore(setting: PersistedSetting<QuickLayout>) {
  return create<QuickLayoutState>((set, get) => {
    const save = (next: QuickLayout): void => {
      setting.write({ ids: next.ids, hidden: next.hidden });
      set(next);
    };
    return {
      ...setting.read(),
      toggle: (id) => save({ ids: toggleId(get().ids, id), hidden: get().hidden }),
      move: (id, toIndex) => save({ ids: moveId(get().ids, id, toIndex), hidden: get().hidden }),
      setHidden: (hidden) => save({ ids: get().ids, hidden }),
      reset: () => {
        setting.forget();
        set({ ids: [...DEFAULT_QUICK_IDS], hidden: false });
      },
    };
  });
}

export const useQuickLayout = createQuickLayoutStore(quickLayoutSetting());
