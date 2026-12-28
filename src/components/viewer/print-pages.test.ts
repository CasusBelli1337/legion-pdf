/**
 * The print sheet over a document with a page too large to draw: that page is
 * left out, the rest print, and the footer says so once.
 */

import { describe, expect, it, vi } from 'vitest';
import { PageTooLargeError } from '../../lib/page-guard';
import { drawSheet, sheetNotice } from './print-pages';
import type { DrawnPage, DrawnSheet } from './print-pages';

const LETTER = { width: 612, height: 792 };
const LEGAL = { width: 612, height: 1008 };

/** Draws every page but those in `tooLarge`, which refuse as the page guard makes them. */
function drawer(tooLarge: readonly number[], size = LETTER) {
  return vi.fn(async (page: number): Promise<DrawnPage> => {
    if (tooLarge.includes(page)) throw new PageTooLargeError(page);
    return { url: `blob:page-${page}`, size };
  });
}

function steps(draw: (page: number) => Promise<DrawnPage>) {
  return { draw, before: vi.fn(), after: vi.fn() };
}

describe('drawSheet', () => {
  it('leaves out the page too large to draw and prints the rest, in order', async () => {
    const sheet = await drawSheet(3, steps(drawer([2])));
    expect(sheet.urls).toEqual(['blob:page-1', 'blob:page-3']);
    expect(sheet.leftOut).toEqual([2]);
  });

  it('keeps the readout moving over every page, the left-out one included', async () => {
    const run = steps(drawer([2]));
    await drawSheet(3, run);
    expect(run.before.mock.calls.map(([page]) => page)).toEqual([1, 2, 3]);
    expect(run.after).toHaveBeenCalledTimes(3);
  });

  it('still fails the print on any other drawing failure', async () => {
    const broken = vi.fn(async (page: number): Promise<DrawnPage> => {
      if (page === 2) throw new Error('The browser refused a 2D canvas context.');
      return { url: 'blob:x', size: LETTER };
    });
    await expect(drawSheet(3, steps(broken))).rejects.toThrow('refused a 2D canvas');
  });

  it('stops when the step after a page says so', async () => {
    const run = steps(drawer([]));
    run.after.mockImplementationOnce(() => {
      throw new Error('Preparing the document for printing was stopped.');
    });
    await expect(drawSheet(3, run)).rejects.toThrow('was stopped');
  });

  it('gives the reason, not an empty print dialog, when no page can be drawn', async () => {
    await expect(drawSheet(2, steps(drawer([1, 2])))).rejects.toThrow(
      'Pages 1 and 2 were left out: a part of each unpacks to more than 256 MB.'
    );
  });
});

describe('sheetNotice', () => {
  const sheet = (
    leftOut: number[],
    sizes = [LETTER, LETTER]
  ): Pick<DrawnSheet, 'sizes' | 'leftOut'> => ({
    leftOut,
    sizes,
  });

  it('says once which page was left out', () => {
    expect(sheetNotice(sheet([7]))).toBe(
      'Page 7 was left out: a part of it unpacks to more than 256 MB.'
    );
  });

  it('says nothing about an ordinary sheet', () => {
    expect(sheetNotice(sheet([]))).toBeNull();
  });

  it('puts the missing page before the paper size when both need saying', () => {
    const notice = sheetNotice(sheet([7], [LETTER, LEGAL])) ?? '';
    expect(notice.startsWith('Page 7 was left out')).toBe(true);
    expect(notice).toContain('Pages are not all one size');
  });
});
