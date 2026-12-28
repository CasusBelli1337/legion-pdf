/**
 * One-time hints instead of a tour: the first time a tool is turned on, one
 * sentence about it, and never again. People who skip a tutorial do as well as
 * people who read one, so there is no welcome screen and no video – just the
 * one thing worth knowing, at the moment it is useful.
 *
 * Config over code: a hint is an entry in FIRST_HINTS, keyed by the tool's id
 * (the same ids the quick-tools bar and All tools use). Which hints have been
 * seen is remembered across restarts; "Show hints again" forgets it.
 */

import { create } from 'zustand';
import {
  persistedSetting,
  type PersistedSetting,
  type StorageLike,
} from '@renderer/lib/persisted-settings';
import { onPageToolId } from './armed-tool';
import type { QuickState } from './quick-tools-config';

export interface FirstHint {
  /** The tool's id, as the quick-tools bar and All tools name it. */
  id: string;
  /** The one sentence, shown in bold. */
  title: string;
  /** What to do next, or what to watch out for. */
  detail: string;
}

export const FIRST_HINTS: readonly FirstHint[] = [
  {
    id: 'edit-text',
    title: 'Dashed boxes are text you can change.',
    detail: 'Click one to edit it. Press Esc when you are done.',
  },
  {
    id: 'highlight',
    title: 'Drag across the words you want to highlight.',
    detail: 'Highlight stays on for the next passage. Press Esc or pick Select when you are done.',
  },
  {
    id: 'comment',
    title: 'Click the spot on the page where the note belongs.',
    detail: 'Comment turns off after one note. Double-click it to keep it on for several.',
  },
  {
    id: 'add-text',
    title: 'Drag a box on the page, then type in it.',
    detail: 'Add text stays on for the next box. Press Esc or pick Select when you are done.',
  },
  {
    id: 'cover-text',
    title: 'Drag over the words you want to replace, then type the new ones.',
    detail:
      'The words under the box are removed from the file, not just hidden. A scanned picture is only covered.',
  },
  {
    id: 'signature',
    title: 'Import your signature once, then drag it from the panel onto the page.',
    detail: 'You can move and resize it until you save. Saving makes it part of the page.',
  },
  {
    id: 'exhibit',
    title: 'Choose the label and pages, then press Stamp the exhibit.',
    detail: 'The outline on the page shows where the stamp will land before anything changes.',
  },
  {
    id: 'redact',
    title: 'Mark what has to go, then press Redact and destroy.',
    detail:
      'Nothing is removed until then – the marked text is still in the file. The redacted copy opens in a new tab.',
  },
];

const HINT_IDS: readonly string[] = FIRST_HINTS.map((hint) => hint.id);

/**
 * Every tool that is on right now, by id: the one armed on the page, and the
 * panel open in the left pane (Stamps & Marks by the tab it shows).
 */
export function activeToolIds(state: QuickState): string[] {
  const onPage = onPageToolId(state.markup, state.text);
  const panel = state.toolId === 'stamps' ? (state.stampsTab ?? 'stamps') : state.toolId;
  return [onPage, panel].filter((id): id is string => id !== null);
}

/** The hint for a tool that has just come on and has never had its hint shown. */
export function hintToShow(
  before: readonly string[],
  now: readonly string[],
  seen: ReadonlySet<string>
): FirstHint | null {
  const fresh = now.filter((id) => !before.includes(id) && !seen.has(id));
  return FIRST_HINTS.find((hint) => fresh.includes(hint.id)) ?? null;
}

/** A stored list is read back as only the hint ids this build has. */
export function parseSeen(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(raw.filter((id): id is string => typeof id === 'string' && HINT_IDS.includes(id))),
  ];
}

interface HintsSeenState {
  seen: readonly string[];
  markSeen(id: string): void;
  reset(): void;
}

export function hintsSeenSetting(storage?: StorageLike | null): PersistedSetting<string[]> {
  return persistedSetting('hints-seen', 1, parseSeen, storage);
}

export function createHintsSeenStore(setting: PersistedSetting<string[]>) {
  return create<HintsSeenState>((set, get) => ({
    seen: setting.read(),
    markSeen: (id) => {
      if (get().seen.includes(id)) return;
      const seen = [...get().seen, id];
      setting.write(seen);
      set({ seen });
    },
    reset: () => {
      setting.forget();
      set({ seen: [] });
    },
  }));
}

export const useHintsSeen = createHintsSeenStore(hintsSeenSetting());
