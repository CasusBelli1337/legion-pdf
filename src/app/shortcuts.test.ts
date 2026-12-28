import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ariaKeyshortcuts, shortcutProps } from './shortcuts';

const SRC = resolve(import.meta.dirname, '..');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('a shortcut, said to a screen reader', () => {
  it('spells the keys the way aria-keyshortcuts wants them', () => {
    expect(ariaKeyshortcuts('Ctrl+Shift+S')).toBe('Control+Shift+S');
    expect(ariaKeyshortcuts('Ctrl+\\')).toBe('Control+\\');
    expect(ariaKeyshortcuts('Ctrl+-')).toBe('Control+-');
    expect(ariaKeyshortcuts('F8')).toBe('F8');
    expect(ariaKeyshortcuts('Esc')).toBe('Escape');
  });

  it('puts the same key in the tooltip and in aria-keyshortcuts', () => {
    expect(shortcutProps('Save', 'Ctrl+S')).toEqual({
      'data-tip': 'Save (Ctrl+S)',
      'aria-description': 'Save (Ctrl+S)',
      'aria-keyshortcuts': 'Control+S',
    });
    expect(shortcutProps('All tools', undefined)).toEqual({
      'data-tip': 'All tools',
      'aria-description': 'All tools',
    });
  });
});

describe('a shortcut on a Mac', () => {
  it('shows Apple’s signs and tells a screen reader the Command key', () => {
    expect(shortcutProps('Save As', 'Ctrl+Shift+S', 'mac')).toEqual({
      'data-tip': 'Save As (⇧⌘S)',
      'aria-description': 'Save As (⇧⌘S)',
      'aria-keyshortcuts': 'Meta+Shift+S',
    });
    expect(ariaKeyshortcuts('Ctrl+Y', 'mac')).toBe('Meta+Shift+Z');
  });
});

describe('no tooltip names a key by hand', () => {
  // A key written straight into a tooltip ("Save (Ctrl+S)") would have no
  // aria-keyshortcuts beside it; shortcutProps writes both, so it is the only way in.
  const HAND_WRITTEN =
    /(?:title|data-tip)(?:=|:\s*)[{"'`][^\n]*\((?:Ctrl|Alt|Shift|Esc|Enter|Home|End|Delete|Del|F\d{1,2})\b[^)]*\)/;

  it('recognises a key written by hand, and not one passed to the helper', () => {
    expect(HAND_WRITTEN.test('title="Save (Ctrl+S)"')).toBe(true);
    expect(
      HAND_WRITTEN.test('title={`Fit width (${KEYS.fit})`}'.replace('${KEYS.fit}', 'Ctrl+2'))
    ).toBe(true);
    expect(HAND_WRITTEN.test("title: 'Close (Esc)'")).toBe(true);
    expect(HAND_WRITTEN.test("{...shortcutProps('Close', 'Esc')}")).toBe(false);
    expect(HAND_WRITTEN.test('title="Drag to resize. Double-click to reset."')).toBe(false);
  });

  it('every .tsx tooltip with a key goes through shortcuts.ts', () => {
    const offenders = tsxFiles(SRC).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, at: `${relative(SRC, file)}:${index + 1}` }))
        .filter(({ line }) => HAND_WRITTEN.test(line))
        .map(({ at }) => at)
    );
    expect(offenders).toEqual([]);
  });
});
