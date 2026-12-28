import { describe, expect, it } from 'vitest';
import { makePng } from '@core/ocr/png-fixture.testkit';
import { burnRects } from './burn';
import { pixelAt } from './raster.testkit';
import { recognitionCopy } from './recognition-copy';
import type { PixelRect } from './types';

type Pixel = [number, number, number, number];

const WIDTH = 120;
const HEIGHT = 80;
const PAPER: Pixel = [255, 255, 255, 255];
const BAR: PixelRect = { x: 40, y: 30, width: 30, height: 12 };

function burnedWith(bars: PixelRect[], paint: (x: number, y: number) => Pixel) {
  const png = makePng({ width: WIDTH, height: HEIGHT, channels: 4, paint });
  return { png: burnRects(png, bars).png, bars };
}

const isUnder = (bar: PixelRect, x: number, y: number): boolean =>
  x >= bar.x && x < bar.x + bar.width && y >= bar.y && y < bar.y + bar.height;

describe('the picture text recognition reads', () => {
  it('shows paper where the bar is, and the bar stays black in the burned picture', () => {
    const burned = burnedWith([BAR], () => PAPER);
    const before = Uint8Array.from(burned.png);
    const copy = recognitionCopy(burned);

    expect(pixelAt(copy, 45, 35)).toEqual([255, 255, 255]);
    expect(pixelAt(burned.png, 45, 35)).toEqual([0, 0, 0]);
    expect(burned.png).toEqual(before);
  });

  // The proof that a mark cannot reach recognition: whatever stood under it,
  // the copy comes out the same, byte for byte.
  it('is the same picture whatever the marked area held', () => {
    const secrets: ((x: number, y: number) => Pixel)[] = [
      () => PAPER,
      () => [10, 10, 10, 255],
      (x, y) => ((x + y) % 2 === 0 ? [200, 0, 0, 255] : [0, 0, 200, 255]),
    ];
    const [first, ...others] = secrets.map((secret) =>
      recognitionCopy(burnedWith([BAR], (x, y) => (isUnder(BAR, x, y) ? secret(x, y) : PAPER)))
    );
    for (const other of others) expect(other).toEqual(first);
  });

  it('leaves every pixel outside the bars as it was', () => {
    const ink = (x: number, y: number): Pixel => (y === 50 && x > 20 ? [30, 30, 30, 255] : PAPER);
    const copy = recognitionCopy(burnedWith([BAR], ink));

    expect(pixelAt(copy, 60, 50)).toEqual([30, 30, 30]);
    expect(pixelAt(copy, 60, 51)).toEqual([255, 255, 255]);
  });

  it('takes the shading of a table cell, not white', () => {
    const copy = recognitionCopy(burnedWith([BAR], () => [219, 219, 230, 255]));

    expect(pixelAt(copy, 45, 35)).toEqual([219, 219, 230]);
  });

  it('does not take one bar for the background of the bar beside it', () => {
    const beside = { ...BAR, x: BAR.x + BAR.width };
    const copy = recognitionCopy(burnedWith([BAR, beside], () => PAPER));

    expect(pixelAt(copy, 45, 35)).toEqual([255, 255, 255]);
    expect(pixelAt(copy, 80, 35)).toEqual([255, 255, 255]);
  });

  it('turns a page blacked out edge to edge into blank paper', () => {
    const all = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
    const copy = recognitionCopy(burnedWith([all], () => [40, 40, 40, 255]));

    expect(pixelAt(copy, 0, 0)).toEqual([255, 255, 255]);
    expect(pixelAt(copy, WIDTH - 1, HEIGHT - 1)).toEqual([255, 255, 255]);
  });
});
