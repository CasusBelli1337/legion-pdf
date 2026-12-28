import { describe, expect, it } from 'vitest';
import { testPage } from '../../lib/glyphs/glyph-testkit';
import { findMatchesOnPage } from './text-search';

const page = testPage([
  { text: 'HALVERSON DYNAMICS, INC.', x: 100, y: 500, hasEOL: true },
  { text: 'Wilmington, Illinois', x: 100, y: 486 },
]);

describe('findMatchesOnPage', () => {
  it('boxes the letters of the hit, from the glyphs that draw them', () => {
    const result = findMatchesOnPage(page.items, 'dynamics', 1, 0, page.map);
    expect(result.matches).toEqual([
      { page: 1, text: 'DYNAMICS', index: 0, quads: [{ x: 148, y: 498, width: 40, height: 11 }] },
    ]);
    expect(result.approximate).toBe(0);
  });

  it('starts the box below the baseline, where the descenders are', () => {
    const [match] = findMatchesOnPage(page.items, 'Wilmington', 1, 0, page.map).matches;
    expect(match?.quads[0]?.y).toBeLessThan(486);
    expect(match?.quads[0]?.x).toBe(100);
    expect(match?.quads[0]?.width).toBe(50);
  });

  it('continues the document-wide ordinal', () => {
    const result = findMatchesOnPage(page.items, 'in', 3, 7, page.map);
    expect(result.matches.map((match) => match.index)).toEqual([7, 8, 9]);
    expect(result.nextIndex).toBe(10);
    expect(result.matches.every((match) => match.page === 3)).toBe(true);
  });

  it('treats an empty or whitespace query as no search at all', () => {
    const result = findMatchesOnPage(page.items, '   ', 1, 4, page.map);
    expect(result.matches).toEqual([]);
    expect(result.nextIndex).toBe(4);
  });

  it('boxes the WHOLE run when no glyph positions are given – wide is safe, beside the word is a leak', () => {
    const result = findMatchesOnPage(page.items, 'dynamics', 1, 0);
    const quad = result.matches[0]?.quads[0];
    expect(result.approximate).toBe(1);
    expect(quad?.x).toBe(100);
    expect(quad?.width).toBe(page.items[0]?.width);
    // Below the baseline too: a run's own height stops at the baseline.
    expect(quad?.y).toBeLessThan(500);
  });

  it('offers related places beside the hits, never among them', () => {
    const result = findMatchesOnPage(page.items, 'Halverson Dynamics', 1, 0, page.map);
    expect(result.matches).toHaveLength(1);
    expect(result.related).toEqual([]);
    const lone = testPage([{ text: 'Halverson Dynamics met Halverson alone', x: 0, y: 0 }]);
    const offered = findMatchesOnPage(lone.items, 'Halverson Dynamics', 1, 0, lone.map);
    expect(offered.matches).toHaveLength(1);
    expect(offered.related.map((match) => match.text)).toEqual(['Halverson']);
  });

  it('ignores entries that are not text', () => {
    const items = [{ type: 'beginMarkedContent' }, ...page.items];
    expect(findMatchesOnPage(items, 'illinois', 1, 0).matches).toHaveLength(1);
  });
});
