import { describe, expect, it } from 'vitest';
import type { TextParagraph } from './model';
import { contentHeight } from './page-flow';
import { fitToBody } from './page-fit';

function paragraph(lines: number, before: number): TextParagraph {
  const line = { cells: [], baseline: 0, x: 72, right: 540, sizePt: 12, blockId: null };
  return {
    kind: 'text',
    lines: Array.from({ length: lines }, (_, index) => ({ ...line, baseline: 700 - 14 * index })),
    alignment: 'left',
    leadingPt: 14,
    indentLeftPt: 0,
    indentRightPt: 0,
    firstLinePt: 0,
    spaceBeforePt: before,
    tabStops: [],
    top: 700,
  };
}

describe('a page whose heights add up to more than the body holds', () => {
  it('gives the overrun back out of its gaps, and leaves every line of text its box', () => {
    const page = [paragraph(10, 0), paragraph(10, 20), paragraph(10, 20), paragraph(0, 0)];
    const before = contentHeight(page); // 30 lines and a blank at 14, plus 40 of space
    expect(fitToBody(page, before - 18)).toBe(true);
    expect(contentHeight(page)).toBeCloseTo(before - 18, 3);
    expect(page.slice(0, 3).every((entry) => entry.leadingPt === 14)).toBe(true);
    expect(page[1]!.spaceBeforePt).toBeLessThan(20);
  });

  it('leaves a page that fits, or overruns by too much, alone', () => {
    const page = [paragraph(10, 10), paragraph(10, 10)];
    expect(fitToBody(page, 400)).toBe(false);
    expect(fitToBody(page, 100)).toBe(false);
    expect(page[0]!.spaceBeforePt).toBe(10);
  });
});
