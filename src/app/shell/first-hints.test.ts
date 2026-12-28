import { describe, expect, it, vi } from 'vitest';
vi.mock('../tool-actions', () => ({
  armComment: vi.fn(),
  armHighlight: vi.fn(),
  armText: vi.fn(),
  openStamps: vi.fn(),
  removeHiddenInformation: vi.fn(),
  selectTool: vi.fn(),
  backToSelect: vi.fn(),
  toggleTool: vi.fn(),
}));
vi.mock('../document-actions', () => ({ createPdfFromFiles: vi.fn() }));

import type { StorageLike } from '@renderer/lib/persisted-settings';
import type { QuickState } from './quick-tools-config';
import { CHOOSABLE_IDS } from './quick-tools-choices';
import {
  FIRST_HINTS,
  activeToolIds,
  createHintsSeenStore,
  hintToShow,
  hintsSeenSetting,
  parseSeen,
} from './first-hints';
import { applyButtonLabel } from '@renderer/features/redact/redact-messages';

describe('the Redact hint', () => {
  it('names the button the panel really shows, marked or not', () => {
    const hint = FIRST_HINTS.find((candidate) => candidate.id === 'redact');
    expect(hint?.title).toContain(applyButtonLabel(0));
    expect(applyButtonLabel(3).startsWith(applyButtonLabel(0))).toBe(true);
  });
});

const IDLE: QuickState = { markup: 'off', text: 'off', toolId: null, stampsTab: null };

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('the hints themselves', () => {
  const ids = FIRST_HINTS.map((hint) => hint.id);

  it('cover at least the tools the owner named, once each', () => {
    for (const id of ['edit-text', 'highlight', 'comment', 'add-text', 'signature', 'exhibit']) {
      expect(ids).toContain(id);
    }
    expect(ids).toContain('redact');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('are keyed by ids the tools really have, so none is unreachable', () => {
    for (const id of ids) expect([...CHOOSABLE_IDS, 'cover-text'], id).toContain(id);
  });

  it('read as plain sentences with no em dash', () => {
    for (const hint of FIRST_HINTS) {
      expect(hint.title.endsWith('.'), hint.id).toBe(true);
      expect(`${hint.title}${hint.detail}`, hint.id).not.toMatch(/—/);
    }
  });
});

describe('which tools are on', () => {
  it('names the on-page tool and the open panel, Stamps & Marks by its tab', () => {
    expect(activeToolIds(IDLE)).toEqual([]);
    expect(activeToolIds({ ...IDLE, markup: 'comment', toolId: 'redact' })).toEqual([
      'comment',
      'redact',
    ]);
    expect(activeToolIds({ ...IDLE, text: 'edit' })).toEqual(['edit-text']);
    expect(activeToolIds({ ...IDLE, toolId: 'stamps', stampsTab: 'exhibit' })).toEqual(['exhibit']);
  });
});

describe('when a hint shows', () => {
  it('shows the first time a tool comes on', () => {
    expect(hintToShow([], ['highlight'], new Set())?.id).toBe('highlight');
  });

  it('never again once seen', () => {
    expect(hintToShow([], ['highlight'], new Set(['highlight']))).toBeNull();
  });

  it('only for a tool that has just come on, not one that was already on', () => {
    expect(hintToShow(['redact'], ['redact'], new Set())).toBeNull();
    expect(hintToShow(['redact'], ['comment', 'redact'], new Set())?.id).toBe('comment');
  });

  it('not for a tool that has no hint', () => {
    expect(hintToShow([], ['bates'], new Set())).toBeNull();
  });
});

describe('seen hints across a restart', () => {
  it('read back only hint ids this build has, whatever was stored', () => {
    expect(parseSeen(['comment', 'gone', 3, 'comment'])).toEqual(['comment']);
    expect(parseSeen('comment')).toEqual([]);
    expect(parseSeen(undefined)).toEqual([]);
  });

  it('stay seen after a relaunch, and Show hints again forgets them', () => {
    const storage = memoryStorage();
    createHintsSeenStore(hintsSeenSetting(storage)).getState().markSeen('comment');

    const relaunched = createHintsSeenStore(hintsSeenSetting(storage));
    expect(relaunched.getState().seen).toEqual(['comment']);

    relaunched.getState().reset();
    expect(createHintsSeenStore(hintsSeenSetting(storage)).getState().seen).toEqual([]);
  });
});
