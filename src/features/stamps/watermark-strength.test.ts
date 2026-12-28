import { describe, expect, it } from 'vitest';
import { STRENGTH, opacityToPercent, percentToOpacity } from './watermark-strength';

describe('watermark strength as a percentage', () => {
  it('shows the default 0.2 as 20% and sends 20% back as exactly 0.2', () => {
    expect(opacityToPercent(0.2)).toBe(20);
    expect(percentToOpacity(20)).toBe(0.2);
  });

  it('runs from 5% to 100% in steps of 5', () => {
    expect(STRENGTH).toEqual({ min: 5, max: 100, step: 5 });
    expect(percentToOpacity(5)).toBe(0.05);
    expect(percentToOpacity(100)).toBe(1);
  });

  it('round-trips every step on the slider', () => {
    for (let percent = STRENGTH.min; percent <= STRENGTH.max; percent += STRENGTH.step) {
      expect(opacityToPercent(percentToOpacity(percent))).toBe(percent);
    }
  });

  it('snaps an opacity between steps to the nearest one', () => {
    expect(opacityToPercent(0.33)).toBe(35);
    expect(opacityToPercent(0.31)).toBe(30);
    expect(opacityToPercent(0.1 + 0.2)).toBe(30);
  });

  it('keeps anything off the scale on it', () => {
    expect(opacityToPercent(0)).toBe(5);
    expect(opacityToPercent(1.7)).toBe(100);
    expect(percentToOpacity(-40)).toBe(0.05);
    expect(percentToOpacity(Number.NaN)).toBe(0.05);
    expect(opacityToPercent(Number.POSITIVE_INFINITY)).toBe(5);
  });
});
