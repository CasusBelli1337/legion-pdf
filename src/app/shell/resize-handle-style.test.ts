import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HANDLE_DRAGGING, HANDLE_FOCUS, HANDLE_IDLE, handleClasses } from './resize-handle-style';

const TOKENS = readFileSync(resolve(import.meta.dirname, '../../styles/tokens.css'), 'utf8');
const LIGHT = /@theme\s*\{([\s\S]*?)\n\}/.exec(TOKENS)?.[1] ?? '';
const DARK = /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/.exec(TOKENS)?.[1] ?? '';

/** The colour a `bg-<token>` utility paints in a theme block (dark falls back to light). */
function colourOf(utility: string, block: string): string {
  const token = /bg-([\w-]+)/.exec(utility)?.[1] ?? '';
  const find = (text: string) => new RegExp(`--color-${token}:\\s*([^;]+);`).exec(text)?.[1];
  const value = find(block) ?? find(LIGHT);
  if (value === undefined) throw new Error(`no colour token for ${utility}`);
  return value.trim().toLowerCase();
}

/** WCAG relative luminance of "#rrggbb". */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const hover = /hover:(bg-[\w-]+)/.exec(HANDLE_IDLE)?.[1] ?? '';
const focus = /focus-visible:(bg-[\w-]+)/.exec(HANDLE_FOCUS)?.[1] ?? '';
const idle = /^(bg-[\w-]+)/.exec(HANDLE_IDLE)?.[1] ?? '';

describe('the panel splitter shows focus apart from hover', () => {
  // The old focus colour (armory-focus) sat at 1.6:1 against the hover violet in
  // dark and 1.3:1 in light: different numbers, the same look.
  it.each([
    ['light', LIGHT],
    ['dark', DARK],
  ])('in the %s theme, focus stands at 2:1 or more from hover, drag and rest', (_name, block) => {
    const [onFocus, ...others] = [focus, hover, HANDLE_DRAGGING, idle].map((utility) =>
      colourOf(utility, block)
    );
    for (const other of others) expect(contrast(onFocus ?? '', other)).toBeGreaterThanOrEqual(2);
  });

  it('would have caught the old focus colour', () => {
    expect(contrast(colourOf('bg-armory-focus', DARK), colourOf(hover, DARK))).toBeLessThan(2);
  });

  it('uses tokens only, and keeps the focus style whether or not it is being dragged', () => {
    for (const dragging of [false, true]) {
      const classes = handleClasses(dragging);
      expect(classes).toContain(HANDLE_FOCUS);
      expect(classes).not.toMatch(
        /#[0-9a-f]{3,6}\b|\b(?:bg|text)-(?:white|black|gray|zinc|purple)/
      );
    }
  });
});
