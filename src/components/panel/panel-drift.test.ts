/**
 * Drift guard for the panel kit (`#seam:panel-kit`): no tool panel or side
 * panel sets a font size of its own. Panels drifted to 12 px body text in
 * some and 14 px in others before the kit existed; the type scale now lives in
 * `panel-classes.ts` alone, and a panel reaches it through TYPE, the kit's
 * primitives, `text-ui` (13 px) or `text-xs` (12 px).
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');

/** Every tool panel and side panel, and what they are built from. */
const PANEL_DIRS = [
  'src/features/about',
  'src/features/centurion',
  'src/features/combine',
  'src/features/comments',
  'src/features/esign',
  'src/features/export',
  'src/features/feedback',
  'src/features/forms',
  'src/features/ocr',
  'src/features/organize',
  'src/features/properties',
  'src/features/redact',
  'src/features/signature',
  'src/features/stamps',
  'src/components/thumbnails',
];

/** A size outside the scale: Tailwind's 14 px and up, or any size written by hand. */
const OFF_SCALE = /\btext-(?:sm|base|lg|[2-9]?xl)\b|\btext-\[\d+(?:\.\d+)?(?:px|rem|em)\]/g;

/**
 * Places that are not panel text and keep their own size, each for a reason.
 * Keyed by file, then the exact class it may use.
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {};

function shippedFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return shippedFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|testkit/.test(name) ? [path] : [];
  });
}

export function offScaleSizes(source: string, allowed: readonly string[] = []): string[] {
  return [...source.matchAll(OFF_SCALE)]
    .map((match) => match[0])
    .filter((size) => !allowed.includes(size));
}

describe('the panel type scale', () => {
  it('is the only place a panel gets a font size from', () => {
    const found = PANEL_DIRS.flatMap((dir) => shippedFiles(join(ROOT, dir))).flatMap((path) => {
      const name = relative(ROOT, path);
      return offScaleSizes(readFileSync(path, 'utf8'), ALLOWED[name]).map(
        (size) => `${name}: ${size} – use TYPE from components/panel, text-ui or text-xs`
      );
    });
    expect(found).toEqual([]);
  });

  it('would catch a hand-set size', () => {
    expect(offScaleSizes('className="text-[15px] text-sm text-xs text-ui text-lg"')).toEqual([
      'text-[15px]',
      'text-sm',
      'text-lg',
    ]);
    expect(offScaleSizes('text-sm', ['text-sm'])).toEqual([]);
  });

  it('reads every panel folder', () => {
    for (const dir of PANEL_DIRS) {
      expect(shippedFiles(join(ROOT, dir)).length, dir).toBeGreaterThan(0);
    }
  });
});
