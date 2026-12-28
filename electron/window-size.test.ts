import { describe, expect, it } from 'vitest';
import { SMALLEST, windowSizeFor } from './window-size';

describe('the first window', () => {
  it('opens at 1400x900 where there is room', () => {
    expect(windowSizeFor({ width: 2560, height: 1392 })).toEqual({
      width: 1400,
      height: 900,
      minWidth: SMALLEST.width,
      minHeight: SMALLEST.height,
    });
  });

  // The old 1100x700 minimum was larger than this whole screen.
  it('fits a 1366x768 laptop at 125% scaling, with room to be made smaller', () => {
    const size = windowSizeFor({ width: 1093, height: 566 });
    expect(size).toMatchObject({ width: 1093, height: 566 });
    expect(size.minWidth).toBeLessThan(1093);
    expect(size.minHeight).toBeLessThan(566);
  });

  it('never insists on more than a very small screen has', () => {
    expect(windowSizeFor({ width: 911, height: 464 })).toEqual({
      width: 911,
      height: 464,
      minWidth: 911,
      minHeight: 464,
    });
  });
});
