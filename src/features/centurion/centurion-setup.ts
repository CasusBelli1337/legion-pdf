/**
 * The half of Centurion's state that is about how it is set up, not about a
 * conversation: which providers have a key, which model answers, and which one
 * of the header's sections is open. Composed into the store in
 * `centurion-store.ts`.
 */

import type { AiProvider, AiSettings } from '@shared/centurion-models';

/** What can be open under the header. One at a time: the conversation gets the rest. */
export type HeaderSection = 'context' | 'model' | 'menu' | 'keys';

export interface CenturionSetup {
  /** null until the main process has been asked. Never holds a key, only whether there is one. */
  settings: AiSettings | null;
  section: HeaderSection | null;
  /** The provider the keys section was opened for: its key box is open and has the cursor. */
  keysFor: AiProvider | null;
  setSettings(settings: AiSettings): void;
  toggleSection(section: HeaderSection): void;
  openKeys(provider: AiProvider | null): void;
  openSection(section: HeaderSection): void;
  closeSection(): void;
}

/** What the panel assumes when main cannot answer: nothing is set up. */
export const NO_SETTINGS: AiSettings = {
  keys: { anthropic: false, openai: false },
  modelId: null,
};

export function hasAnyKey(settings: AiSettings): boolean {
  return Object.values(settings.keys).some(Boolean);
}

const CLOSED = { section: null, keysFor: null } as const;

type SetupSetter = (updater: (state: CenturionSetup) => Partial<CenturionSetup>) => void;

export function setupState(set: SetupSetter): CenturionSetup {
  return {
    settings: null,
    ...CLOSED,
    // With no key left the panel shows the first-run form, which is this same
    // section; leaving it open would show it again after the first key is saved.
    setSettings: (settings) => set(() => ({ settings, ...(hasAnyKey(settings) ? {} : CLOSED) })),
    toggleSection: (section) =>
      set((state) => ({ section: state.section === section ? null : section, keysFor: null })),
    openKeys: (provider) => set(() => ({ section: 'keys', keysFor: provider })),
    openSection: (section) => set(() => ({ section, keysFor: null })),
    closeSection: () => set(() => CLOSED),
  };
}
