import { describe, expect, it, vi } from 'vitest';
// The entries' actions reach the viewer and pdf.js, which need a browser. The
// lists and the stored layout are what is under test, so the actions are stood in for.
vi.mock('../tool-actions', () => ({
  armComment: vi.fn(),
  armHighlight: vi.fn(),
  armText: vi.fn(),
  backToSelect: vi.fn(),
  openStamps: vi.fn(),
  removeHiddenInformation: vi.fn(),
  selectTool: vi.fn(),
  toggleTool: vi.fn(),
}));
vi.mock('../document-actions', () => ({ createPdfFromFiles: vi.fn() }));

import type { StorageLike } from '@renderer/lib/persisted-settings';
import { TOOL_CATALOG } from '../tool-catalog';
import { QUICK_TOOLS, type QuickState } from './quick-tools-config';
import {
  CHOOSABLE_IDS,
  CHOOSABLE_TOOLS,
  DEFAULT_QUICK_IDS,
  SELECT_ID,
  toolsFor,
} from './quick-tools-choices';
import {
  FIRST_SHIPPED_IDS,
  createQuickLayoutStore,
  moveId,
  parseQuickLayout,
  quickLayoutSetting,
  toggleId,
} from './quick-tools-layout';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const IDLE: QuickState = { markup: 'off', text: 'off', toolId: null, stampsTab: null };

describe('the tools the bar can carry', () => {
  it('offers every All tools entry, once, and never Select', () => {
    for (const entry of TOOL_CATALOG) expect(CHOOSABLE_IDS, entry.id).toContain(entry.id);
    expect(new Set(CHOOSABLE_IDS).size).toBe(CHOOSABLE_IDS.length);
    expect(CHOOSABLE_IDS).not.toContain(SELECT_ID);
  });

  it('ships the bar as quick-tools-config lists it, after Select', () => {
    expect(QUICK_TOOLS[0]?.id).toBe(SELECT_ID);
    expect(DEFAULT_QUICK_IDS).toEqual(QUICK_TOOLS.slice(1).map((tool) => tool.id));
  });

  it('keeps the bar form of a tool on both lists, under its one name', () => {
    const [addText] = toolsFor(['add-text']);
    expect(addText?.label).toBe('Add or cover text');
    expect(addText?.hint).toBe('Draw a box on the page and type in it');
  });

  it('shows an added tool pressed while it is on, and only then', () => {
    const pressed = (state: QuickState): string[] =>
      CHOOSABLE_TOOLS.filter((tool) => tool.isOn(state)).map((tool) => tool.id);
    expect(pressed(IDLE)).toEqual([]);
    expect(pressed({ ...IDLE, toolId: 'bates' })).toEqual(['bates']);
    expect(pressed({ ...IDLE, text: 'edit' })).toEqual(['edit-text']);
    expect(pressed({ ...IDLE, toolId: 'stamps', stampsTab: 'watermark' })).toEqual(['watermark']);
  });

  it('shows exactly one shipped button pressed: Select only when nothing else is armed or open', () => {
    const pressed = (state: QuickState): string[] =>
      QUICK_TOOLS.filter((tool) => tool.isOn(state)).map((tool) => tool.id);
    expect(pressed(IDLE)).toEqual([SELECT_ID]);
    // The merged-build defect: the Redaction panel open lit Select AND Redact.
    expect(pressed({ ...IDLE, toolId: 'redact' })).toEqual(['redact']);
    expect(pressed({ ...IDLE, markup: 'highlight' })).toEqual(['highlight']);
    expect(pressed({ ...IDLE, text: 'text' })).toEqual(['add-text']);
    expect(pressed({ ...IDLE, toolId: 'stamps', stampsTab: 'exhibit' })).toEqual(['exhibit']);
    expect(pressed({ ...IDLE, toolId: 'centurion' })).toEqual(['centurion']);
    expect(pressed({ ...IDLE, toolId: 'bates' })).toEqual([]);
  });
});

describe('reading a stored layout', () => {
  const known = ['highlight', 'comment', 'redact'];
  const defaults = ['highlight', 'comment'];

  it('falls back to the shipped bar for nothing, garbage, or the wrong shape', () => {
    for (const raw of [undefined, null, 'x', 42, [], { ids: 'highlight' }]) {
      expect(parseQuickLayout(raw, known, defaults)).toEqual({ ids: defaults, hidden: false });
    }
  });

  it('drops ids this build does not know, and repeats, and never crashes', () => {
    const raw = { ids: ['redact', 'gone-tool', 7, null, 'redact', 'comment'], hidden: true };
    expect(parseQuickLayout(raw, known, defaults)).toEqual({
      ids: ['redact', 'comment'],
      hidden: true,
    });
  });

  it('keeps a bar the attorney emptied on purpose', () => {
    expect(parseQuickLayout({ ids: [] }, known, defaults).ids).toEqual([]);
  });
});

describe('a new shipped button and the bar an attorney already has', () => {
  function relaunchedWith(stored: object): readonly string[] {
    const storage = memoryStorage();
    storage.setItem(quickLayoutSetting(storage).key, JSON.stringify(stored));
    return createQuickLayoutStore(quickLayoutSetting(storage)).getState().ids;
  }

  it('ships Centurion last, in a group of its own', () => {
    expect(DEFAULT_QUICK_IDS).toEqual([...FIRST_SHIPPED_IDS, 'centurion']);
    expect(QUICK_TOOLS.at(-1)).toMatchObject({ id: 'centurion', startsGroup: true });
  });

  it('gives the new button to an attorney whose saved bar is the old shipped one', () => {
    expect(relaunchedWith({ ids: FIRST_SHIPPED_IDS, hidden: false })).toEqual(DEFAULT_QUICK_IDS);
  });

  it('leaves a bar the attorney changed exactly as it is', () => {
    const ids = ['redact', 'highlight'];
    expect(relaunchedWith({ ids, hidden: false })).toEqual(ids);
    expect(relaunchedWith({ ids: [], hidden: false })).toEqual([]);
  });

  it('keeps Centurion off once the attorney takes it off, though that is the old bar', () => {
    const storage = memoryStorage();
    createQuickLayoutStore(quickLayoutSetting(storage)).getState().toggle('centurion');
    const relaunched = createQuickLayoutStore(quickLayoutSetting(storage)).getState();
    expect(relaunched.ids).toEqual(FIRST_SHIPPED_IDS);
  });
});

describe('changing the bar', () => {
  it('ticks a tool on at the end, and off again', () => {
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  it('adds a tool above Centurion while Centurion is at the foot of the bar', () => {
    expect(toggleId(['redact', 'centurion'], 'ocr')).toEqual(['redact', 'ocr', 'centurion']);
    expect(toggleId(['centurion', 'redact'], 'ocr')).toEqual(['centurion', 'redact', 'ocr']);
  });

  it('moves a tool into the place it is dropped on, either way', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c', 'd'], 'c', 0)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('moves one step with the arrows, and not past either end', () => {
    expect(moveId(['a', 'b', 'c'], 'b', 0)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b', 'c'], 'b', 2)).toEqual(['a', 'c', 'b']);
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveId(['a', 'b', 'c'], 'c', 9)).toEqual(['a', 'b', 'c']);
    expect(moveId(['a', 'b'], 'zz', 0)).toEqual(['a', 'b']);
  });
});

describe('the bar across a restart', () => {
  it('comes back as the attorney left it, and Reset puts it back as shipped', () => {
    const storage = memoryStorage();
    const first = createQuickLayoutStore(quickLayoutSetting(storage));
    first.getState().toggle('bates');
    first.getState().move('bates', 0);
    first.getState().setHidden(true);

    const relaunched = createQuickLayoutStore(quickLayoutSetting(storage)).getState();
    expect(relaunched.ids[0]).toBe('bates');
    expect(relaunched.hidden).toBe(true);

    relaunched.reset();
    expect(storage.data.size).toBe(0);
    const afterReset = createQuickLayoutStore(quickLayoutSetting(storage)).getState();
    expect(afterReset.ids).toEqual(DEFAULT_QUICK_IDS);
    expect(afterReset.hidden).toBe(false);
  });

  it('starts as shipped when the stored entry is corrupt', () => {
    const storage = memoryStorage();
    storage.setItem(quickLayoutSetting(storage).key, '{not json');
    const store = createQuickLayoutStore(quickLayoutSetting(storage)).getState();
    expect(store.ids).toEqual(DEFAULT_QUICK_IDS);
  });
});
