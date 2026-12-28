import { describe, expect, it } from 'vitest';
import type { PageOverlayContext } from '@renderer/components/viewer';
import type { TextEditBlock } from '@shared/types';
import { blockEditorLayout, screenFontFor } from './block-editor-layout';
import { ascentPt } from './font-metrics';

/** A page shown at 2 CSS px per point, top-left of the page at (0, 0), 400pt tall. */
function context(scale = 2, height = 400): PageOverlayContext {
  return {
    page: 1,
    rect: { left: 0, top: 0, width: 612 * scale, height: height * scale },
    scale,
    size: { width: 612, height },
    toLocalBox: (rect) => ({
      left: rect.x * scale,
      top: (height - rect.y - rect.height) * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    }),
  };
}

const BLOCK: TextEditBlock = {
  page: 1,
  rect: { x: 60, y: 268, width: 240, height: 46 },
  lines: [
    { text: 'First line, indented', origin: { x: 78, y: 300 }, width: 200 },
    { text: 'second line', origin: { x: 60, y: 286 }, width: 240 },
    { text: 'third.', origin: { x: 60, y: 272 }, width: 60 },
  ],
  text: 'First line, indented second line third.',
  font: {
    documentFont: 'TimesNewRomanPSMT',
    sizePt: 12,
    colorHex: '#000000',
    bold: false,
    italic: false,
    designFamily: 'serif',
    reusable: true,
  },
  leadingPt: 14,
  alignment: 'left',
  measure: { left: 60, right: 300 },
  angle: 0,
};

describe('screenFontFor', () => {
  it('stands the document font in with the closest built-in face and its styling', () => {
    expect(screenFontFor(BLOCK)).toEqual({ family: 'times' });
    expect(
      screenFontFor({ ...BLOCK, font: { ...BLOCK.font, documentFont: 'Calibri-Bold', bold: true } })
    ).toEqual({ family: 'helvetica', bold: true });
    expect(
      screenFontFor({
        ...BLOCK,
        font: { ...BLOCK.font, documentFont: '', designFamily: 'monospace' },
      })
    ).toEqual({ family: 'courier' });
  });
});

describe('blockEditorLayout', () => {
  it('lands the first baseline on the first line origin at the page scale', () => {
    const layout = blockEditorLayout(BLOCK, context(), null, 0);
    // No screen font box: the PDF face's own ascent is assumed, so the baseline
    // sits (lineHeight - height) / 2 + ascent below the top of the surface.
    const ascent = ascentPt('times', 12) * 2;
    const baselineTop = (400 - 300) * 2;
    expect(layout.top + (layout.lineHeightPx - 2 * (0.9 * 12)) / 2 + ascent).toBeCloseTo(
      baselineTop,
      6
    );
    expect(layout.left).toBe(60 * 2);
    expect(layout.fontSizePx).toBe(24);
    expect(layout.lineHeightPx).toBe(28);
    expect(layout.height).toBe(28 * 3);
  });

  it('carries the first-line indent, alignment, and measure into the surface style', () => {
    const layout = blockEditorLayout({ ...BLOCK, alignment: 'justify' }, context(), null, 0);
    expect(layout.style.textIndent).toBe(`${18 * 2}px`);
    expect(layout.style.textAlign).toBe('justify');
    expect(layout.width).toBe(240 * 2 + 2);
    expect(layout.style.transform).toBeUndefined();
  });

  it('turns the surface for text running at an angle', () => {
    const layout = blockEditorLayout({ ...BLOCK, angle: 90 }, context(), null, 0);
    expect(layout.style.transform).toBe('rotate(-90deg)');
  });

  it('never shrinks below the text the attorney has typed', () => {
    expect(blockEditorLayout(BLOCK, context(), null, 500).height).toBe(500);
  });

  /**
   * Regression: a justified line fills the measure exactly, and the screen
   * stand-in face can run a pixel wider than the document's. Cut to the
   * measure, the surface wrapped that line's last word onto a line of its own.
   */
  it('puts paper under lines typed past the foot of the paragraph, and frames them', () => {
    const before = blockEditorLayout(BLOCK, context(), null, 84);
    expect(before.style.backgroundColor).toBeUndefined();
    const spilled = blockEditorLayout(BLOCK, context(), null, 140);
    expect(spilled.style.backgroundColor).toBe('white');
    // The note is placed clear of the frame, so the frame has to reach the last line.
    expect(spilled.frame.top + spilled.frame.height).toBeCloseTo(spilled.top + 140);
    expect(spilled.frame.top).toBeLessThanOrEqual(before.frame.top);
  });

  it('widens just enough that no line the page already has wraps on screen', () => {
    const plain = blockEditorLayout(BLOCK, context(), null, 0).width;
    expect(plain).toBe(240 * 2 + 2);
    // 18pt of first-line indent at 2px a point is 36px of the first line's room.
    expect(blockEditorLayout(BLOCK, context(), null, 0, [470, 400, 100]).width).toBe(470 + 36 + 2);
    expect(blockEditorLayout(BLOCK, context(), null, 0, [300, 300, 100]).width).toBe(plain);
  });

  /**
   * Regression (a declaration on pleading paper): the indent was added to the
   * widest line whichever line that was. A full second line plus the first
   * line's indent widened the surface past the paragraph, and the first line
   * on screen took in "was", which the file wraps to the next line.
   */
  it('counts the first-line indent against the first line only', () => {
    expect(blockEditorLayout(BLOCK, context(), null, 0, [400, 484, 100]).width).toBe(484 + 2);
  });

  it('does not let a face that measures wildly wide blow the surface up', () => {
    expect(blockEditorLayout(BLOCK, context(), null, 0, [5000]).width).toBeCloseTo(
      240 * 2 * 1.08 + 2,
      6
    );
  });

  /**
   * Regression: a heading is one line as wide as its words. Typed into a
   * surface that narrow, an added word wrapped under it on screen — and was
   * then saved on one line, because the engine lets a single line run to the
   * edge of its column. The surface is as wide as the engine's measure.
   */
  it('is as wide as the measure the engine wraps to, not as the words now there', () => {
    const heading: TextEditBlock = {
      ...BLOCK,
      rect: { x: 60, y: 296, width: 50, height: 14 },
      lines: [{ text: 'Key dates', origin: { x: 60, y: 300 }, width: 50 }],
      text: 'Key dates',
      measure: { left: 60, right: 360 },
    };
    expect(blockEditorLayout(heading, context(), null, 0).width).toBe(300 * 2 + 2);
  });

  it('starts a centred line at the left of its column, to be centred across it', () => {
    const title: TextEditBlock = {
      ...BLOCK,
      alignment: 'center',
      lines: [{ text: 'TITLE', origin: { x: 150, y: 300 }, width: 60 }],
      measure: { left: 60, right: 300 },
    };
    const layout = blockEditorLayout(title, context(), null, 0);
    expect(layout.left).toBe(60 * 2);
    expect(layout.style.textAlign).toBe('center');
    expect(layout.style.textIndent).toBe('0px');
  });

  /**
   * Regression: on a page turned a quarter (`/Rotate 90`) upright text is shown
   * running down the screen. The surface was turned by the text's own angle
   * only, so it lay across the words, upright, in the wrong place.
   */
  it('lies the way the words lie on a page that is itself turned', () => {
    const turned: PageOverlayContext = {
      ...context(),
      // A quarter turn clockwise: PDF +x runs down the screen, PDF +y runs right.
      toLocalBox: (rect) => ({ left: rect.y * 2, top: rect.x * 2, width: 0, height: 0 }),
    };
    const layout = blockEditorLayout(BLOCK, turned, null, 0);
    expect(layout.style.transform).toBe('rotate(90deg)');
  });
});
