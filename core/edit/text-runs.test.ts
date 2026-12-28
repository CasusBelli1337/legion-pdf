import { describe, expect, it } from 'vitest';
import type { GlyphMetrics } from './font-widths';
import { placedGlyphs } from './text-lines';
import { scanText } from './text-runs';

function face(width: number): GlyphMetrics {
  return { codeBytes: 1, widthOf: () => width, ascent: 700, descent: -200, approximate: false };
}

const RESOURCES = {
  fonts: new Map([
    ['Body', face(500)],
    ['Bold', face(600)],
  ]),
  forms: new Map(),
};

function scan(content: string) {
  return scanText(new TextEncoder().encode(content), RESOURCES);
}

describe('scanText: q and Q carry the whole text state, not only the transform', () => {
  /**
   * Regression. Acrobat PDFMaker sets a bold heading inside `q … Q` and relies
   * on the `Q` to put the body face back. Restoring only the transform read the
   * rest of the page as bold, in the bold face's widths — every later glyph a
   * little further right than it is, and words out of order.
   */
  it('puts the face, size, spacing, colour and render mode back at Q', () => {
    const { shows } = scan(
      [
        'BT /Body 12 Tf 0.2 g 10 100 Td (ab) Tj ET',
        'q BT /Bold 20 Tf 1 0 0 rg 3 Tr 2 Tc 10 60 Td (cd) Tj ET Q',
        'BT 10 20 Td (ef) Tj ET',
      ].join('\n')
    );
    expect(shows.map((show) => show.fontName)).toEqual(['Body', 'Bold', 'Body']);
    expect(shows.map((show) => show.size)).toEqual([12, 20, 12]);
    expect(shows.map((show) => show.renderMode)).toEqual([0, 3, 0]);
    expect(shows.map((show) => show.fillColor)).toEqual(['#333333', '#ff0000', '#333333']);
    const [, , after] = shows.map((show) =>
      show.items.flatMap((item) => (item.kind === 'glyphs' ? item.glyphs : []))
    );
    // Body widths and no character spacing again: 0.5 × 12, not 0.6 × 20 + 2.
    expect(after?.map((glyph) => glyph.advance)).toEqual([6, 6]);
  });

  it('leaves the state alone at a Q with nothing saved', () => {
    const { shows } = scan('BT /Body 12 Tf ET Q BT 10 20 Td (ef) Tj ET');
    expect(shows[0]?.fontName).toBe('Body');
    expect(shows[0]?.size).toBe(12);
  });
});

describe('placedGlyphs: sizes and advances are what is drawn', () => {
  it('reads a size carried by the text matrix', () => {
    const [first, second] = placedGlyphs(scan('BT /Body 1 Tf 12 0 0 12 72 700 Tm (ab) Tj ET'));
    expect(first?.size).toBe(12);
    expect(first?.advance).toBeCloseTo(6, 6);
    // The next glyph starts where this one's advance ends, in the same units.
    expect((second?.origin.x ?? 0) - (first?.origin.x ?? 0)).toBeCloseTo(first?.advance ?? -1, 6);
  });

  it('reads a size carried by the page transform', () => {
    const [glyph] = placedGlyphs(
      scan('0.12 0 0 0.12 0 0 cm BT /Body 100 Tf 600 5800 Td (a) Tj ET')
    );
    expect(glyph?.size).toBe(12);
    expect(glyph?.origin).toEqual({ x: 72, y: 696 });
  });

  it('keeps the operand as the size under a unit matrix, upright or turned', () => {
    const [upright] = placedGlyphs(scan('BT /Body 11 Tf 72 700 Td (a) Tj ET'));
    const [turned] = placedGlyphs(scan('BT /Body 11 Tf 0 1 -1 0 72 700 Tm (a) Tj ET'));
    expect(upright?.size).toBe(11);
    expect(turned?.size).toBe(11);
  });
});
