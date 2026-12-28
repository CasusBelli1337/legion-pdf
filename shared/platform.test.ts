import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS_MAX_PATH } from './plain-errors';
import { herePlatform, keyLabel, platformId, platformKey, platformWords } from './platform';
import { ROOT, isProse, shippedFiles, shownText } from './ui-wording.testkit';

describe('which words a system gets', () => {
  it('gives a Mac its own, and Linux (development only) the Windows ones it stands in for', () => {
    expect(platformId('darwin')).toBe('mac');
    expect(platformId('win32')).toBe('windows');
    expect(platformId('linux')).toBe('windows');
  });

  it('never tells a Mac owner about Windows', () => {
    const mac = Object.values(platformWords('mac')).join(' ');
    expect(mac).not.toMatch(/Windows|Explorer|\bPC\b|Start menu|installer/);
    expect(platformWords('mac').fileManager).toBe('Finder');
  });

  it('keeps the Windows sentences exactly as they shipped', () => {
    const words = platformWords('windows');
    expect(words.unlockAdvice).toBe('Sign in to Windows normally and try again.');
    expect(words.pathLimit).toBe(`Windows allows (${WINDOWS_MAX_PATH} characters)`);
    expect(`Add them below${words.combineFromFiles}.`).toBe(
      'Add them below – or select several files in File Explorer, right-click, and choose Combine in Legion PDF.'
    );
  });
});

describe('where the code is running', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('believes the preload in a page, and the process in the main process', () => {
    vi.stubGlobal('process', { platform: 'win32' });
    expect(herePlatform()).toBe('windows');
    vi.stubGlobal('librarius', { platform: 'darwin' });
    expect(herePlatform()).toBe('mac');
    vi.stubGlobal('librarius', undefined);
    vi.stubGlobal('process', { platform: 'darwin' });
    expect(herePlatform()).toBe('mac');
    vi.stubGlobal('process', undefined);
    expect(herePlatform()).toBe('windows');
  });
});

describe('a key, as its reader knows it', () => {
  it.each([
    ['Ctrl+S', '⌘S'],
    ['Ctrl+Shift+S', '⇧⌘S'],
    ['Ctrl+Y', '⇧⌘Z'],
    ['Ctrl+Enter', '⌘Return'],
    ['Shift+Enter', '⇧Return'],
    ['Ctrl+Plus', '⌘+'],
    ['Ctrl+-', '⌘-'],
    ['Ctrl+\\', '⌘\\'],
    ['F8', 'F8'],
    ['Esc', 'Esc'],
  ])('%s is %s on a Mac and unchanged on Windows', (shortcut, mac) => {
    expect(keyLabel(shortcut, 'mac')).toBe(mac);
    expect(keyLabel(shortcut, 'windows')).toBe(shortcut);
  });

  it('moves Redo to the key every Mac program uses, and nothing else', () => {
    expect(platformKey('Ctrl+Y', 'mac')).toBe('Ctrl+Shift+Z');
    expect(platformKey('Ctrl+Z', 'mac')).toBe('Ctrl+Z');
    expect(platformKey('Ctrl+Y', 'windows')).toBe('Ctrl+Y');
  });
});

/**
 * #seam:platform-words: a sentence naming Windows, its file manager or a Ctrl key by hand is wrong
 * on half the computers the app runs on. It takes the word from shared/platform.ts instead.
 */
describe('no sentence names one system by hand', () => {
  const ONE_SYSTEM = /\bWindows\b|\bmacOS\b|File Explorer|\bFinder\b|Start menu|\bCtrl\+|this PC\b/;

  /** Files allowed to, and why. */
  const ALLOWED: Readonly<Record<string, string>> = {
    'shared/platform.ts': 'the table itself',
    'electron/services/safe-file-names.ts': 'rules asked only on Windows',
    'electron/services/convert/windows-shell.ts': 'runs only where PowerShell exists',
    // Other work was under way in these when the table was made; docs/references/mac-build.md
    // lists what each still has to change before a Mac build ships.
    'src/features/centurion/keys-form.tsx': 'still to change',
    'src/features/esign/interest.ts': 'still to change',
    'src/features/feedback/feedback-copy.ts': 'still to change',
    'electron/services/feedback/service.ts': 'still to change',
    'electron/services/feedback/outbox.ts': 'still to change',
  };

  it('in any string or JSX text the attorney can read', () => {
    const found = shippedFiles()
      .map((path) => relative(ROOT, path))
      .filter((path) => ALLOWED[path] === undefined)
      .flatMap((path) =>
        shownText(`${ROOT}/${path}`)
          .filter((text) => isProse(text) && ONE_SYSTEM.test(text))
          .map((text) => `${path}: "${text.trim().slice(0, 90)}"`)
      );
    expect(found).toEqual([]);
  });

  it('would catch one, and its list of exceptions is not stale', () => {
    expect(ONE_SYSTEM.test('Open the folder in File Explorer')).toBe(true);
    expect(ONE_SYSTEM.test('Press Ctrl+Enter to save')).toBe(true);
    const waiting = Object.entries(ALLOWED).filter(([, why]) => why === 'still to change');
    for (const [path] of waiting) {
      expect(ONE_SYSTEM.test(readFileSync(`${ROOT}/${path}`, 'utf8')), `${path} is done`).toBe(
        true
      );
    }
  });
});
