import { describe, expect, it } from 'vitest';
import { MAX_ZOOM } from '@renderer/app/store';
import { MAX_CANVAS_PIXELS, canvasRatioFor } from './canvas-budget';

const LETTER = { width: 612, height: 792 };

function pixelsAt(zoom: number, devicePixelRatio: number): number {
  const [width, height] = [LETTER.width * zoom, LETTER.height * zoom];
  return width * height * canvasRatioFor(width, height, devicePixelRatio) ** 2;
}

describe('the canvas budget', () => {
  // Without it this page asked for 124 million pixels, about 500 MB.
  it('holds at the highest zoom on a high-DPI screen', () => {
    expect(pixelsAt(MAX_ZOOM, 2)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS * 1.0001);
  });

  it('leaves everyday zooms at full sharpness', () => {
    expect(canvasRatioFor(LETTER.width * 1.5, LETTER.height * 1.5, 1.25)).toBe(1.25);
    expect(canvasRatioFor(LETTER.width * 4, LETTER.height * 4, 2)).toBe(2);
    expect(canvasRatioFor(LETTER.width * MAX_ZOOM, LETTER.height * MAX_ZOOM, 1)).toBe(1);
  });

  it('never draws past 2x, and copes with a screen that reports no ratio', () => {
    expect(canvasRatioFor(100, 100, 3)).toBe(2);
    expect(canvasRatioFor(100, 100, 0)).toBe(1);
  });
});
