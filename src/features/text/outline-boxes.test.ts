import { describe, expect, it } from 'vitest';
import type { Box } from '@renderer/components/viewer';
import { spaceOutlines } from './outline-boxes';

const PAD = 3;
const GAP = 2;

const bottom = (box: Box | undefined): number => (box?.top ?? 0) + (box?.height ?? 0);
const right = (box: Box | undefined): number => (box?.left ?? 0) + (box?.width ?? 0);

function crosses(a: Box, b: Box): boolean {
  return (
    Math.min(right(a), right(b)) > Math.max(a.left, b.left) &&
    Math.min(bottom(a), bottom(b)) > Math.max(a.top, b.top)
  );
}

describe('spaceOutlines', () => {
  it('gives a lone paragraph its full room', () => {
    expect(spaceOutlines([{ left: 10, top: 10, width: 100, height: 20 }], PAD, GAP)).toEqual([
      { left: 7, top: 7, width: 106, height: 26 },
    ]);
  });

  it('parts two single-spaced paragraphs whose boxes overlap, halfway, a gap apart', () => {
    // A 12pt line on a 12pt grid at 181%: boxes 24px tall every 21.7px.
    const [upper, lower] = spaceOutlines(
      [
        { left: 100, top: 100, width: 200, height: 24 },
        { left: 100, top: 121.7, width: 120, height: 24 },
      ],
      PAD,
      GAP
    );
    expect(lower!.top - bottom(upper)).toBeCloseTo(GAP, 5);
    expect(bottom(upper)).toBeCloseTo((124 + 121.7) / 2 - GAP / 2, 5);
    expect(upper!.left).toBe(97);
  });

  it('parts side-by-side caption cells across the column gutter, not up and down', () => {
    const [left, right_] = spaceOutlines(
      [
        { left: 100, top: 100, width: 200, height: 24 },
        { left: 302, top: 104, width: 150, height: 60 },
      ],
      PAD,
      GAP
    );
    expect(right_!.left - right(left)).toBeCloseTo(GAP, 5);
    expect(left!.top).toBe(97);
    expect(right_!.top).toBe(101);
  });

  it('never lets any two of a caption page’s outlines cross', () => {
    const boxes: Box[] = [
      { left: 190, top: 900, width: 350, height: 24 },
      { left: 190, top: 922, width: 320, height: 24 },
      { left: 625, top: 900, width: 430, height: 110 },
      { left: 360, top: 940, width: 80, height: 24 },
      { left: 230, top: 985, width: 26, height: 24 },
      { left: 190, top: 1010, width: 380, height: 46 },
      { left: 625, top: 1010, width: 225, height: 24 },
    ];
    const drawn = spaceOutlines(boxes, PAD, GAP);
    drawn.forEach((a, i) => drawn.slice(i + 1).forEach((b) => expect(crosses(a, b)).toBe(false)));
  });

  it('leaves a box inside another as it is rather than crushing either', () => {
    const drawn = spaceOutlines(
      [
        { left: 0, top: 0, width: 100, height: 100 },
        { left: 10, top: 10, width: 20, height: 20 },
      ],
      PAD,
      GAP
    );
    expect(drawn.map((box) => box.width)).toEqual([106, 26]);
  });
});
