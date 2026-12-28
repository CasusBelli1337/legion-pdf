import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shellKeyAction } from '../app/shell/shell-keys';
import { railKeyAction } from '../components/thumbnails/rail-selection';
import { pageForKey } from '../components/viewer/view-commands';
import { decideKey } from '../features/text/editor-state';
import { isCommandKey, isPlainKey, isShortcut, isTextEntry, isTypingTarget } from './keys';
import type { KeyPress } from './keys';

/** A stand-in for a DOM element: only the fields the rules read. */
const element = (tagName: string, more: object = {}): EventTarget =>
  ({ tagName, ...more }) as unknown as EventTarget;

const PAGE = element('BODY');
const MODIFIERS = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const;

/** The places an attorney types, each of which keeps every bare key. */
const TYPED_INTO: readonly [string, EventTarget][] = [
  ['a text box (Bates prefix, exhibit label)', element('INPUT', { type: 'text' })],
  ['the find box', element('INPUT', { type: 'search' })],
  ['a form field on the page', element('INPUT', { type: 'text' })],
  ['the Centurion composer', element('TEXTAREA')],
  ['the Edit text box', element('TEXTAREA')],
  ['an editable block', element('DIV', { isContentEditable: true })],
];

/** Every bare key the window answers, and what it does there. */
const WINDOW_KEYS: readonly [string, string, (event: KeyPress) => unknown][] = [
  ['Pages panel', 'F4', shellKeyAction],
  ['put the tool away', 'Escape', shellKeyAction],
  ['first page', 'Home', (event) => pageForKey({ target: null, ...event }, 9)],
  ['last page', 'End', (event) => pageForKey({ target: null, ...event }, 9)],
  ['delete the selected pages', 'Delete', railKeyAction],
  ['delete the selected pages', 'Backspace', railKeyAction],
  ['drop the page selection', 'Escape', railKeyAction],
];

describe('a bare key on the window', () => {
  it.each(WINDOW_KEYS)('%s: %s works on its own', (_what, key, handler) => {
    expect(handler({ key, target: PAGE })).not.toBeNull();
  });

  it.each(
    WINDOW_KEYS.flatMap(([what, key, handler]) =>
      MODIFIERS.map((modifier) => ({ what, key, modifier, handler }))
    )
  )('$what: $key with $modifier down is not ours', ({ key, modifier, handler }) => {
    expect(handler({ key, target: PAGE, [modifier]: true })).toBeNull();
  });

  it.each(
    WINDOW_KEYS.flatMap(([what, key, handler]) =>
      TYPED_INTO.map(([where, target]) => ({ what, key, where, target, handler }))
    )
  )('$what: $key is left alone in $where', ({ key, target, handler }) => {
    expect(handler({ key, target })).toBeNull();
  });
});

describe('Ctrl with a key', () => {
  it.each([
    ['Ctrl+O', { ctrlKey: true }, 'open'],
    ['Command+O', { metaKey: true }, 'open'],
    ['AltGr+O, a letter in Polish', { ctrlKey: true, altKey: true }, null],
    ['Ctrl+Shift+O', { ctrlKey: true, shiftKey: true }, null],
    ['a plain o', {}, null],
  ])('%s', (_name, modifiers, action) => {
    expect(shellKeyAction({ key: 'o', target: PAGE, ...modifiers })).toBe(action);
  });

  it('works from inside a text box, unlike a bare key', () => {
    const composer = element('TEXTAREA');
    expect(shellKeyAction({ key: 'O', ctrlKey: true, target: composer })).toBe('open');
    expect(isCommandKey({ key: 'Enter', ctrlKey: true, target: composer }, 'Enter')).toBe(true);
  });
});

describe('the Edit text box', () => {
  it.each([
    ['Esc', { key: 'Escape' }, 'cancel'],
    ['Alt+Esc', { key: 'Escape', altKey: true }, 'type'],
    ['Ctrl+Enter', { key: 'Enter', ctrlKey: true }, 'commit'],
    ['Enter', { key: 'Enter' }, 'type'],
    ['Esc while an input method is open', { key: 'Escape', isComposing: true }, 'type'],
  ] as const)('%s', (_name, event, meaning) => {
    expect(decideKey(event)).toBe(meaning);
  });
});

describe('telling typing from a shortcut', () => {
  it('counts only what text goes into as typing', () => {
    for (const [, target] of TYPED_INTO) expect(isTextEntry(target)).toBe(true);
    for (const type of ['checkbox', 'radio', 'button', 'range', 'file']) {
      expect(isTextEntry(element('INPUT', { type })), type).toBe(false);
    }
    expect(isTextEntry(element('BUTTON'))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });

  it('leaves a list and a slider their own keys', () => {
    expect(isTypingTarget(element('SELECT'))).toBe(true);
    expect(isTypingTarget(element('INPUT', { type: 'range' }))).toBe(true);
    expect(isTypingTarget(element('INPUT', { type: 'checkbox' }))).toBe(false);
  });

  it('hears an input method through a React event too', () => {
    expect(isPlainKey({ key: 'Enter', nativeEvent: { isComposing: true } }, 'Enter')).toBe(false);
    expect(isShortcut({ key: 'Enter', nativeEvent: { isComposing: false } }, 'Enter')).toBe(true);
  });
});

describe('every keyboard handler', () => {
  const SRC = resolve(import.meta.dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return files(path);
      return /\.tsx?$/.test(name) && !/\.(test|testkit)\.tsx?$/.test(name) ? [path] : [];
    });

  /** Handlers that name no key themselves, or act on none. */
  const REVIEWED: Readonly<Record<string, string>> = {
    'components/tooltip-layer.tsx': 'watches how the attorney moves; takes no key',
    'components/viewer/use-document-selection.ts': 'watches Shift with the arrows; takes no key',
    'features/find/box-options.ts': 'isModified first; Shift+Enter steps back',
    'features/find/find-keys.ts': 'isModified first; Shift+Enter steps back',
  };

  it('compares keys only through lib/keys', () => {
    const bare = files(SRC).filter((path) =>
      /\bevent\.key\s*(?:===|!==|\.toLowerCase)/.test(readFileSync(path, 'utf8'))
    );
    const offenders = bare
      .map((path) => relative(SRC, path).replaceAll('\\', '/'))
      .filter((path) => path !== 'lib/keys.ts' && !(path in REVIEWED))
      // A file that asks lib/keys first may then tell two allowed keys apart.
      .filter((path) => !readFileSync(join(SRC, path), 'utf8').includes('lib/keys'));
    expect(offenders).toEqual([]);
  });
});
