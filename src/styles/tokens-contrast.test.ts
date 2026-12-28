/**
 * The dark-theme fixes of December 2026 held as numbers, read from tokens.css:
 * an empty checkbox that looked disabled, a slider track that glared, a heavy
 * line between the pane and the page, and greyed-out tool names too dim to
 * read. Each is measured in both themes (WCAG contrast).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS = readFileSync(resolve(import.meta.dirname, 'tokens.css'), 'utf8');
const LIGHT = /@theme\s*\{([\s\S]*?)\n\}/.exec(TOKENS)?.[1] ?? '';
const DARK = /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/.exec(TOKENS)?.[1] ?? '';
const THEMES = [
  ['light', LIGHT],
  ['dark', DARK],
] as const;

/** A token's value in a theme; dark falls back to light, and var(--color-x) is followed. */
function colour(token: string, block: string): string {
  const find = (text: string) => new RegExp(`--color-${token}:\\s*([^;]+);`).exec(text)?.[1];
  const value = (find(block) ?? find(LIGHT))?.trim();
  if (value === undefined) throw new Error(`no colour token ${token}`);
  const alias = /^var\(--color-([\w-]+)\)$/.exec(value)?.[1];
  return alias === undefined ? value.toLowerCase() : colour(alias, block);
}

const DISABLED = Number(/--opacity-disabled:\s*([\d.]+)/.exec(TOKENS)?.[1]);

function channels(hex: string): number[] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

function luminance(rgb: number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** `fg` painted at `alpha` over `bg`. */
function over(fg: string, bg: string, alpha: number): number[] {
  const [f, b] = [channels(fg), channels(bg)];
  return f.map((value, index) => Math.round(value * alpha + (b[index] ?? 0) * (1 - alpha)));
}

describe.each(THEMES)('the %s theme', (_name, block) => {
  const on = (fg: string, bg: string) =>
    contrast(channels(colour(fg, block)), channels(colour(bg, block)));

  it('draws an empty checkbox with an edge of 3:1 or more on every panel surface', () => {
    for (const surface of ['armory-surface', 'armory-elevated', 'armory-base', 'control-fill']) {
      expect(on('control-border', surface)).toBeGreaterThanOrEqual(3);
    }
  });

  // The owner asked for "a little yellow triangle and exclamation mark".
  it('draws the update triangle in yellow, its edge or its fill clear of the footer', () => {
    const [red = 0, green = 0, blue = 0] = channels(colour('update-fill', block));
    expect(green / red).toBeGreaterThan(0.85);
    expect(blue / red).toBeLessThan(0.4);
    expect(on('update-edge', 'update-fill')).toBeGreaterThanOrEqual(4.5);
    for (const footer of ['armory-surface', 'armory-interactive']) {
      expect(Math.max(on('update-edge', footer), on('update-fill', footer))).toBeGreaterThan(4.5);
    }
  });

  it('keeps a greyed-out tool name readable (4.5:1) and its icon visible (3:1)', () => {
    const surface = colour('armory-surface', block);
    const name = over(colour('text-primary', block), surface, DISABLED);
    const icon = over(colour('brand-400', block), surface, DISABLED);
    expect(contrast(name, channels(surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(icon, channels(surface))).toBeGreaterThanOrEqual(3);
  });

  it('never makes the splitter heavier than a one-pixel border', () => {
    expect(on('armory-splitter', 'armory-surface')).toBeLessThanOrEqual(
      on('armory-border', 'armory-surface')
    );
  });
});

describe('the slider', () => {
  // The browser paints the empty part of the track to contrast with the accent:
  // a dark accent on the dark pane gave a near-white track (#efefef).
  it('takes a light accent in dark, so its empty track stays dark', () => {
    expect(luminance(channels(colour('slider-accent', DARK)))).toBeGreaterThan(0.3);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('one dimming for a control that cannot be used yet', () => {
  it('dims disabled controls with the token, never a fixed opacity of their own', () => {
    const src = resolve(import.meta.dirname, '..');
    const offenders = sourceFiles(src).filter((path) =>
      /disabled:opacity-\d|cursor-not-allowed opacity-\d/.test(readFileSync(path, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});

describe('the pointer over a control that is off', () => {
  // The rules are in index.css, for every control at once.
  it('is never the red "not allowed" circle', () => {
    const src = resolve(import.meta.dirname, '..');
    const styles = ['styles/index.css', 'components/viewer/annotation-layer.css'];
    const files = [...sourceFiles(src), ...styles.map((path) => join(src, path))];
    const offenders = files.filter((path) =>
      /cursor(?:-|: ?)not-allowed/.test(readFileSync(path, 'utf8'))
    );
    expect(offenders).toEqual([]);
    expect(readFileSync(join(src, 'styles/index.css'), 'utf8')).toMatch(
      /:root:has\(:is\(\[role='progressbar'\], \[data-working\]\)\)[^}]*cursor: progress;/
    );
  });
});
