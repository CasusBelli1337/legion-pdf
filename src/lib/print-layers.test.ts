/**
 * Red team round 6, R6-H1: paper must get the layers set to PRINT. Print used
 * to send the screen's layers, so "print-only notes" printed from every other
 * reader and not from Legion PDF, and the render proof never drew them.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./pdfjs', () => ({}));

import { printLayersOf } from './print-layers';

type Pdf = Parameters<typeof printLayersOf>[0];

function fakePdf(printVisible: Record<string, boolean>) {
  const set = vi.fn();
  const display = { setVisibility: set, intent: 'display' };
  const print = {
    [Symbol.iterator]: () =>
      Object.entries(printVisible)
        .map(([id, visible]) => [id, { visible }] as const)
        [Symbol.iterator](),
  };
  const getOptionalContentConfig = vi.fn(({ intent }: { intent: string }) =>
    Promise.resolve(intent === 'print' ? print : display)
  );
  return { pdf: { getOptionalContentConfig } as unknown as Pdf, display, set };
}

describe('the layers a page prints with', () => {
  it('is the screen configuration with every layer set to its print state', async () => {
    const { pdf, display, set } = fakePdf({ notes: true, banner: false });
    const config = await printLayersOf(pdf);
    // The screen's configuration object: only the layers differ, never which comments draw.
    expect(config).toBe(display);
    expect(set.mock.calls).toEqual([
      ['notes', true, false],
      ['banner', false, false],
    ]);
  });

  it.each(['src/components/viewer/print-controller.ts', 'src/lib/rasterize.ts'])(
    'is what %s draws with',
    (file) => {
      const source = readFileSync(resolve(__dirname, '../..', file), 'utf8');
      expect(source).toMatch(/optionalContentConfigPromise: printLayersOf\(/);
    }
  );
});
