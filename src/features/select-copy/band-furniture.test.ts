import { describe, expect, it } from 'vitest';
import { isBandFurniture, isSharedBandText } from './band-furniture';

describe('text at the paper’s edge', () => {
  it('is a running foot by its form: page numbers, stamps, document numbers, print footers', () => {
    for (const text of ['3', '- 3 -', 'Page 3 of 12', 'SAMPLE000123', '4100-2200-0001.1']) {
      expect(isBandFurniture('footer', text), text).toBe(true);
      expect(isBandFurniture('header', text), text).toBe(true);
    }
    expect(isBandFurniture('header', 'https://example.invalid/page 1/2')).toBe(true);
    expect(isBandFurniture('footer', '12/27/2026, 3:15 PM')).toBe(true);
  });

  it('is a title line in capitals at the foot only', () => {
    const title = 'MEMORANDUM OF POINTS AND AUTHORITIES';
    expect(isBandFurniture('footer', title)).toBe(true);
    expect(isBandFurniture('header', title)).toBe(false);
    expect(isBandFurniture('footer', 'EXHIBIT')).toBe(false);
  });

  it('is the page’s own text otherwise', () => {
    expect(isBandFurniture('header', 'Ottoline Q. Thistlewood (SBN 999001)')).toBe(false);
    expect(isBandFurniture('header', 'BRAMBLE, THISTLEWOOD & QUILL LLP')).toBe(false);
    expect(isBandFurniture('footer', 'Very truly yours,')).toBe(false);
  });

  it('is furniture when another page carries it, numbers aside', () => {
    const shared = new Set(['sample v. widget — page # of ##']);
    expect(isSharedBandText('Sample v. Widget — Page 3 of 12', shared)).toBe(true);
    expect(isSharedBandText('Sample v. Widget', shared)).toBe(false);
  });
});
