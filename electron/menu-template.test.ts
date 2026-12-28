import { describe, expect, it, vi } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';
import type { MenuAction } from '@shared/types';
import { appMenuTemplate } from './menu-template';

type Item = MenuItemConstructorOptions;

function build(isDevelopment = false, platform: NodeJS.Platform = 'win32') {
  const send = vi.fn<(action: MenuAction) => void>();
  return { send, template: appMenuTemplate(send, { isDevelopment, version: '9.9.9', platform }) };
}

function items(template: Item[]): Item[] {
  return template.flatMap((menu) => (Array.isArray(menu.submenu) ? menu.submenu : []));
}

/**
 * The keys Electron binds to a role when the template names none (Windows and
 * Linux). A role item still takes its key, so the uniqueness check has to see it.
 */
const ROLE_DEFAULTS: Readonly<Record<string, string>> = {
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y',
  cut: 'Ctrl+X',
  copy: 'Ctrl+C',
  paste: 'Ctrl+V',
  selectAll: 'Ctrl+A',
  reload: 'Ctrl+R',
  forceReload: 'Ctrl+Shift+R',
  toggleDevTools: 'Ctrl+Shift+I',
  togglefullscreen: 'F11',
  quit: 'Ctrl+Q',
};

/** One spelling per key: Ctrl for every alias, modifiers in a fixed order. */
function normalize(accelerator: string): string {
  const parts = accelerator.split('+').map((part) => (part === '' ? 'Plus' : part));
  const key = parts.pop() ?? '';
  const modifiers = parts.map((part) =>
    /^(CmdOrCtrl|CommandOrControl|Control|Ctrl)$/i.test(part) ? 'Ctrl' : part
  );
  return [...new Set(modifiers)].sort().concat(key.toUpperCase()).join('+');
}

function effectiveAccelerator(entry: Item): string | undefined {
  const explicit = entry.accelerator ?? (entry.role ? ROLE_DEFAULTS[entry.role] : undefined);
  return explicit === undefined ? undefined : normalize(explicit);
}

function withAccelerator(template: Item[], accelerator: string): Item | undefined {
  return items(template).find((entry) => entry.accelerator === accelerator);
}

/**
 * The menu bar is hidden, so these accelerators are the ONLY key path to these
 * commands and nothing on screen would show one going missing. Each row is a
 * shortcut an attorney's hands already know.
 */
describe('the keyboard shortcuts the hidden menu registers', () => {
  const expected: ReadonlyArray<readonly [string, MenuAction]> = [
    ['CmdOrCtrl+O', 'open'],
    ['CmdOrCtrl+S', 'save'],
    ['CmdOrCtrl+Shift+S', 'saveAs'],
    ['CmdOrCtrl+Shift+E', 'exportAs'],
    ['CmdOrCtrl+P', 'print'],
    ['CmdOrCtrl+Z', 'undo'],
    ['CmdOrCtrl+Y', 'redo'],
    ['CmdOrCtrl+E', 'editText'],
    ['CmdOrCtrl+Plus', 'zoomIn'],
    ['CmdOrCtrl+-', 'zoomOut'],
    // Acrobat's meanings: 0 fits the page, 1 is actual size, 2 fits the width.
    ['CmdOrCtrl+0', 'fitPage'],
    ['CmdOrCtrl+1', 'actualSize'],
    ['CmdOrCtrl+2', 'fitWidth'],
    ['CmdOrCtrl+Shift+N', 'goToPage'],
    ['CmdOrCtrl+Shift+D', 'deletePages'],
    ['CmdOrCtrl+Shift+I', 'insertPages'],
    ['CmdOrCtrl+Shift+R', 'rotatePages'],
    ['CmdOrCtrl+D', 'documentProperties'],
    ['CmdOrCtrl+\\', 'splitView'],
    ['F8', 'sendFeedback'],
  ];

  it.each(expected)('%s sends "%s"', (accelerator, action) => {
    const { send, template } = build();
    const entry = withAccelerator(template, accelerator);
    expect(entry, `no menu item is bound to ${accelerator}`).toBeDefined();
    entry?.click?.(undefined as never, undefined as never, undefined as never);
    expect(send).toHaveBeenCalledWith(action);
  });

  it('binds each accelerator exactly once, so two items cannot fight over a key', () => {
    const { template } = build(true);
    const accelerators = items(template)
      .map(effectiveAccelerator)
      .filter((value): value is string => value !== undefined);
    expect(accelerators.length).toBeGreaterThan(expected.length);
    expect(new Set(accelerators).size).toBe(accelerators.length);
  });

  // Electron gives these roles Ctrl+Shift+I and Ctrl+Shift+R of its own, which
  // would swallow Insert and Rotate pages in every development build.
  it('gives the developer items keys of their own, clear of the page keys', () => {
    const developer = items(build(true).template).filter(
      (entry) => entry.role === 'reload' || entry.role === 'toggleDevTools'
    );
    expect(developer).toHaveLength(2);
    for (const entry of developer) {
      expect(entry.accelerator, entry.role).toBeDefined();
      expect(['Ctrl+Shift+I', 'Ctrl+Shift+R']).not.toContain(normalize(entry.accelerator ?? ''));
    }
  });
});

describe('the rest of the menu', () => {
  it.each([
    ['Create a PDF…', 'createPdf'],
    ['Combine files…', 'combineFiles'],
    ['Check for updates', 'checkForUpdates'],
  ] as const)('"%s" sends "%s" without a shortcut', (label, action) => {
    const { send, template } = build();
    const entry = items(template).find((candidate) => candidate.label === label);
    expect(entry, `no menu item is labelled ${label}`).toBeDefined();
    expect(entry?.accelerator).toBeUndefined();
    entry?.click?.(undefined as never, undefined as never, undefined as never);
    expect(send).toHaveBeenCalledWith(action);
  });

  it('names the product on Quit and About', () => {
    const { template } = build();
    const labels = items(template).map((entry) => entry.label);
    expect(labels).toContain('Quit Legion PDF');
    expect(labels).toContain('About Legion PDF');
  });

  it('puts Check for Updates under Help, between the version and About', () => {
    const { template } = build();
    const help = template.find((menu) => menu.label === '&Help');
    const labels = (Array.isArray(help?.submenu) ? help.submenu : []).map((entry) => entry.label);
    expect(labels).toEqual([
      'Version 9.9.9',
      'Check for updates',
      'Send feedback…',
      'About Legion PDF',
    ]);
  });

  it('shows the version it was handed, and does not let it be clicked', () => {
    const { template } = build();
    const version = items(template).find((entry) => entry.label === 'Version 9.9.9');
    expect(version?.enabled).toBe(false);
  });

  it('keeps the developer items out of a packaged build', () => {
    const roles = (isDevelopment: boolean) =>
      items(build(isDevelopment).template).map((entry) => entry.role);
    expect(roles(true)).toContain('toggleDevTools');
    expect(roles(false)).not.toContain('toggleDevTools');
  });
});

describe('the menu bar on a Mac', () => {
  const mac = () => build(false, 'darwin').template;
  const labels = (template: Item[]) => template.map((menu) => menu.label);

  it("puts the app's own menu first and a Window menu before Help", () => {
    expect(labels(mac())).toEqual([
      'Legion PDF',
      '&File',
      '&Edit',
      '&View',
      '&Document',
      'Window',
      '&Help',
    ]);
    const own = (mac()[0]?.submenu as Item[]).map((entry) => entry.role ?? entry.label);
    expect(own).toEqual(expect.arrayContaining(['About Legion PDF', 'hide', 'quit']));
  });

  it('has one Quit, in the app menu, and closes a tab with Command-W', () => {
    expect(items(mac()).filter((entry) => entry.role === 'quit')).toHaveLength(1);
    const { send, template } = build(false, 'darwin');
    const close = withAccelerator(template, 'CmdOrCtrl+W');
    close?.click?.(undefined as never, undefined as never, undefined as never);
    expect(send).toHaveBeenCalledWith('closeTab');
  });

  it('redoes with Shift-Command-Z, and registers no key twice or with a bare Ctrl', () => {
    const redo = items(mac()).find((entry) => entry.label === 'Redo');
    expect(redo?.accelerator).toBe('CmdOrCtrl+Shift+Z');
    // What macOS itself gives these roles; the Windows defaults do not apply there.
    const taken = ['CmdOrCtrl+Q', 'CmdOrCtrl+H', 'Alt+CmdOrCtrl+H', 'CmdOrCtrl+M'];
    const keys = items(mac())
      .map((entry) => entry.accelerator)
      .filter((key): key is string => key !== undefined);
    expect(keys.filter((key) => /^(Ctrl|Control)\+/.test(key))).toEqual([]);
    const all = [...keys, ...taken].map(normalize);
    expect(new Set(all).size).toBe(all.length);
  });

  // 0.10.1 and earlier: Ctrl+W did nothing on Windows, where every other tabbed program closes the tab.
  it.each(['win32', 'linux'] as const)(
    'keeps its menus and closes a tab on Ctrl+W on %s',
    (platform) => {
      const { template, send } = build(false, platform);
      expect(labels(template)).toEqual(['&File', '&Edit', '&View', '&Document', '&Help']);
      const close = withAccelerator(template, 'CmdOrCtrl+W');
      expect(close?.label).toBe('Close tab');
      close?.click?.(undefined as never, undefined as never, undefined as never);
      expect(send).toHaveBeenCalledWith('closeTab');
      expect(withAccelerator(template, 'CmdOrCtrl+Y')?.label).toBe('Redo');
    }
  );
});
