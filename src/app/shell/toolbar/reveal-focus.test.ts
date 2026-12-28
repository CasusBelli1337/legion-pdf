import { describe, expect, it } from 'vitest';
import { revealShift } from './reveal-focus';

// A 1100px row whose sticky right group starts at x = 760.
const ROW = { left: 0, right: 1100 };
const TRAILING_LEFT = 760;

describe('a focused toolbar control is never under the sticky right group', () => {
  it('scrolls a control hidden under the group out to its left, with room to spare', () => {
    expect(revealShift({ left: 740, right: 772 }, ROW, TRAILING_LEFT)).toBe(772 - 752);
    expect(revealShift({ left: 900, right: 932 }, ROW, TRAILING_LEFT)).toBe(932 - 752);
  });

  it('scrolls back a control cut off at the left edge', () => {
    expect(revealShift({ left: -20, right: 12 }, ROW, TRAILING_LEFT)).toBe(-28);
  });

  it('leaves a control that is already in the clear where it is', () => {
    expect(revealShift({ left: 100, right: 132 }, ROW, TRAILING_LEFT)).toBe(0);
    expect(revealShift({ left: 700, right: 752 }, ROW, TRAILING_LEFT)).toBe(0);
  });
});
