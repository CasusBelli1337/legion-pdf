import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// What the entries DO reaches the viewer and pdf.js, which need a browser. The
// lists themselves are what is under test, so the actions are stood in for.
vi.mock('./tool-actions', () => ({
  armComment: vi.fn(),
  armHighlight: vi.fn(),
  armText: vi.fn(),
  flattenMarkups: vi.fn(),
  openPageAction: vi.fn(),
  openStamps: vi.fn(),
  removeHiddenInformation: vi.fn(),
  selectTool: vi.fn(),
  backToSelect: vi.fn(),
  toggleTool: vi.fn(),
}));
vi.mock('./document-actions', () => ({ createPdfFromFiles: vi.fn() }));

import type { MenuAction } from '@shared/types';
import { VIEW_SHORTCUTS } from '../components/viewer/view-commands';
import { ariaKeyshortcuts } from './shortcuts';
import { QUICK_TOOLS, type QuickState } from './shell/quick-tools-config';
import { openPageAction, toggleTool } from './tool-actions';
import { TOOL_CATALOG, filterTools, toolForMenuAction, withShortcut } from './tool-catalog';

const IDLE: QuickState = { markup: 'off', text: 'off', toolId: null, stampsTab: null };

describe('the All tools list', () => {
  it('names every job once', () => {
    const ids = TOOL_CATALOG.map((tool) => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
    const titles = TOOL_CATALOG.map((tool) => tool.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('leaves no panel unreachable', () => {
    // Every panel id is either an entry of its own or (Stamps & Marks) reached
    // tab by tab, so a registered tool can never be missing from the list.
    // Read from the registry's source: importing it would load every panel.
    const registry = readFileSync(resolve(import.meta.dirname, 'tool-registry.ts'), 'utf8');
    const panelIds = [
      ...registry.matchAll(/\{ id: '([a-z-]+)', title:|(?:job|page)\('([a-z-]+)'/g),
    ].map((m) => m[1] ?? m[2]);
    expect(panelIds.length).toBeGreaterThanOrEqual(10);
    // Feedback, About and Privacy are not jobs on a document: they open from the foot of
    // the list (and Help, F8, About's own links).
    const fromTheFoot = ['stamps', 'feedback', 'about', 'privacy'];
    const reachable = new Set([...TOOL_CATALOG.map((tool) => tool.id), ...fromTheFoot]);
    for (const id of panelIds) expect(reachable.has(id ?? ''), id).toBe(true);
  });

  it('finds a tool by a word in its name or in what it does', () => {
    expect(filterTools('bates').map((tool) => tool.id)).toEqual(['bates']);
    expect(filterTools('  METADATA ').map((tool) => tool.id)).toEqual(['scrub']);
    expect(filterTools('')).toBe(TOOL_CATALOG);
    expect(filterTools('zzz')).toHaveLength(0);
  });

  it('lists Flatten beside Remove hidden information, and says it is not a cleanup', () => {
    const ids = TOOL_CATALOG.map((tool) => tool.id);
    expect(ids.indexOf('flatten')).toBe(ids.indexOf('scrub') + 1);
    expect(filterTools('flatten').map((tool) => tool.id)).toEqual(['flatten']);
    const flatten = TOOL_CATALOG.find((tool) => tool.id === 'flatten');
    expect(flatten?.hint).toContain('does not remove hidden information');
  });
});

describe('the quick-tools bar', () => {
  const pressed = (state: QuickState): string[] =>
    QUICK_TOOLS.filter((tool) => tool.isOn(state)).map((tool) => tool.id);

  it('shows Select pressed when nothing is armed', () => {
    expect(pressed(IDLE)).toEqual(['select']);
  });

  it('shows exactly the armed tool pressed', () => {
    expect(pressed({ ...IDLE, markup: 'highlight' })).toEqual(['highlight']);
    expect(pressed({ ...IDLE, markup: 'comment' })).toEqual(['comment']);
    expect(pressed({ ...IDLE, text: 'text' })).toEqual(['add-text']);
  });

  it('shows a panel tool pressed while its panel is open, and Select no longer', () => {
    expect(pressed({ ...IDLE, toolId: 'redact' })).toEqual(['redact']);
    expect(pressed({ ...IDLE, toolId: 'stamps', stampsTab: 'signature' })).toEqual(['signature']);
    expect(pressed({ ...IDLE, toolId: 'stamps', stampsTab: 'watermark' })).toEqual([]);
  });
});

/**
 * The menu template, loaded at run time. It belongs to the main process (its
 * types are Electron's), and the hidden menu is what registers every key, so
 * this is the one place the two halves can be held together.
 */
interface MenuEntry {
  label?: string;
  accelerator?: string;
  role?: string;
  click?: () => void;
  submenu?: MenuEntry[];
}
type MenuTemplate = (
  send: (action: MenuAction) => void,
  facts: { isDevelopment: boolean; version: string; platform: string }
) => MenuEntry[];
const MENU_TEMPLATE = resolve(import.meta.dirname, '../../electron/menu-template.ts');
const { appMenuTemplate } = (await import(/* @vite-ignore */ MENU_TEMPLATE)) as {
  appMenuTemplate: MenuTemplate;
};

function menu(isDevelopment: boolean) {
  const sent: MenuAction[] = [];
  const template = appMenuTemplate((action) => sent.push(action), {
    isDevelopment,
    version: '0.0.0',
    platform: 'win32',
  });
  return { entries: template.flatMap((top) => top.submenu ?? []), sent };
}

/** "Ctrl+Shift+D" as the attorney reads it, as the menu registers it. */
function acceleratorOf(shortcut: string): string {
  return shortcut.replace(/^Ctrl\+/, 'CmdOrCtrl+');
}

/** The action the menu item for `shortcut` sends, or undefined when nothing has that key. */
function actionFor(shortcut: string): MenuAction | undefined {
  const { entries, sent } = menu(false);
  entries.find((entry) => entry.accelerator === acceleratorOf(shortcut))?.click?.();
  return sent[0];
}

// #seam:tool-catalog – the shortcuts the All tools rows, the find box and the
// tooltips show are the keys the hidden menu really registers.
describe('the shortcuts the tools show', () => {
  const withKeys = TOOL_CATALOG.filter((tool) => tool.shortcut !== undefined);

  it('covers the Acrobat keys this app promises', () => {
    expect(withKeys.map((tool) => [tool.id, tool.shortcut])).toEqual([
      ['edit-text', 'Ctrl+E'],
      ['delete-pages', 'Ctrl+Shift+D'],
      ['insert-pages', 'Ctrl+Shift+I'],
      ['rotate-pages', 'Ctrl+Shift+R'],
      ['export', 'Ctrl+Shift+E'],
      ['properties', 'Ctrl+D'],
    ]);
  });

  it.each(withKeys.map((tool) => [tool.shortcut ?? '', tool] as const))(
    "%s is registered by the menu and sends that tool's command",
    (shortcut, tool) => {
      expect(tool.menuAction, `${tool.title} has a key but no menu command`).toBeDefined();
      expect(actionFor(shortcut), `nothing in the menu is bound to ${shortcut}`).toBe(
        tool.menuAction
      );
      if (tool.menuAction !== undefined) expect(toolForMenuAction(tool.menuAction)).toBe(tool);
    }
  );

  it('never shows a menu command without its key, or one key on two tools', () => {
    for (const tool of TOOL_CATALOG) {
      expect(tool.shortcut === undefined, tool.id).toBe(tool.menuAction === undefined);
    }
    const keys = withKeys.map((tool) => tool.shortcut);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(Object.entries(VIEW_SHORTCUTS))(
    'the page controls name %s, and the menu registers it',
    (action, shortcut) => {
      expect(actionFor(shortcut)).toBe(action);
    }
  );

  it('registers no accelerator twice, in a development build too', () => {
    for (const isDevelopment of [false, true]) {
      const keys = menu(isDevelopment).entries.flatMap((entry) => entry.accelerator ?? []);
      expect(new Set(keys).size, `isDevelopment=${isDevelopment}`).toBe(keys.length);
    }
  });

  it('puts the key after the tooltip, and leaves a tooltip without one alone', () => {
    expect(withShortcut('Convert', 'export')['data-tip']).toBe('Convert (Ctrl+Shift+E)');
    expect(withShortcut('E-signatures', 'esign')['data-tip']).toBe('E-signatures');
  });

  it('says each key to a screen reader too, from the same entry', () => {
    for (const tool of TOOL_CATALOG.filter((entry) => entry.shortcut !== undefined)) {
      const props = withShortcut(tool.hint, tool.id);
      expect(props['data-tip']).toBe(`${tool.hint} (${tool.shortcut ?? ''})`);
      expect(props['aria-keyshortcuts']).toBe(ariaKeyshortcuts(tool.shortcut ?? ''));
    }
    expect(withShortcut('Convert', 'export')['aria-keyshortcuts']).toBe('Control+Shift+E');
  });
});

describe('the page and properties entries', () => {
  it('opens Organize pages ready on the matching button', () => {
    const run = (id: string): void => TOOL_CATALOG.find((tool) => tool.id === id)?.run();
    run('delete-pages');
    run('insert-pages');
    run('rotate-pages');
    expect(vi.mocked(openPageAction).mock.calls).toEqual([
      ['delete'],
      ['insert-from'],
      ['rotate-cw'],
    ]);
  });

  it('opens Document properties in the left pane', () => {
    TOOL_CATALOG.find((tool) => tool.id === 'properties')?.run();
    expect(toggleTool).toHaveBeenCalledWith('properties');
  });

  it('is found by the words an attorney would type', () => {
    expect(filterTools('delete').map((tool) => tool.id)).toContain('delete-pages');
    expect(filterTools('properties').map((tool) => tool.id)).toEqual(['properties']);
    expect(filterTools('author').map((tool) => tool.id)).toEqual(['scrub', 'properties']);
  });
});
