import { describe, expect, it } from 'vitest';
import { EDGE, GAP, placeTooltip } from './tooltip-place';

const WINDOW = { width: 1100, height: 700 };
const TIP = { width: 200, height: 40 };

describe('where a tooltip goes', () => {
  it('sits under a toolbar button, centered on it', () => {
    const spot = placeTooltip({ left: 500, top: 40, width: 40, height: 32 }, TIP, WINDOW);
    expect(spot).toEqual({ left: 420, top: 40 + 32 + GAP, side: 'bottom' });
  });

  it('slides along rather than run off the right edge', () => {
    const spot = placeTooltip({ left: 1070, top: 40, width: 28, height: 32 }, TIP, WINDOW);
    expect(spot.left).toBe(WINDOW.width - TIP.width - EDGE);
    expect(spot.left + TIP.width).toBeLessThanOrEqual(WINDOW.width - EDGE);
  });

  it('opens to the left of the right-hand strip', () => {
    const target = { left: 1064, top: 300, width: 32, height: 32 };
    const spot = placeTooltip(target, TIP, WINDOW, 'left');
    expect(spot).toEqual({ left: 1064 - TIP.width - GAP, top: 296, side: 'left' });
  });

  it('flips above a control at the foot of the window', () => {
    const spot = placeTooltip({ left: 300, top: 670, width: 30, height: 24 }, TIP, WINDOW);
    expect(spot.side).toBe('top');
    expect(spot.top).toBe(670 - TIP.height - GAP);
  });

  it('stays inside the window beside a quick-tools button low on a short window', () => {
    const spot = placeTooltip({ left: 330, top: 690, width: 36, height: 36 }, TIP, WINDOW, 'right');
    expect(spot.top + TIP.height).toBeLessThanOrEqual(WINDOW.height - EDGE);
    expect(spot.side).toBe('right');
  });

  it('pins a tooltip wider than the window to the left edge', () => {
    const spot = placeTooltip(
      { left: 10, top: 10, width: 20, height: 20 },
      { width: 2000, height: 40 },
      WINDOW
    );
    expect(spot.left).toBe(EDGE);
  });

  it('never covers the Close button of a banner beside the strip icon it names', () => {
    // The Pages icon at the top of the right strip, its tip to the left, and the
    // banner's Close button just left of the icon at the same height.
    const window = { width: 1600, height: 1000 };
    const icon = { left: 1564, top: 88, width: 30, height: 32 };
    const close = { left: 1480, top: 88, width: 60, height: 34 };
    const below = { left: 1564, top: 126, width: 30, height: 32 };
    const above = { left: 1557, top: 42, width: 32, height: 32 };
    const tip = { width: 50, height: 24 };
    const spot = placeTooltip(icon, tip, window, 'left', [close, below, above]);
    const covers = (box: { left: number; top: number; width: number; height: number }) =>
      spot.left < box.left + box.width &&
      box.left < spot.left + tip.width &&
      spot.top < box.top + box.height &&
      box.top < spot.top + tip.height;
    expect([close, below, above, icon].some(covers)).toBe(false);
    expect(spot.side).toBe('left');
    expect(spot.left + tip.width).toBeLessThanOrEqual(icon.left);
  });

  it('takes the other side first when that one is clear', () => {
    const target = { left: 500, top: 300, width: 40, height: 32 };
    const under = { left: 480, top: 336, width: 80, height: 30 };
    const spot = placeTooltip(target, TIP, WINDOW, 'bottom', [under]);
    expect(spot).toEqual({ left: 420, top: 300 - TIP.height - GAP, side: 'top' });
  });

  it('goes where it always went when nothing is in the way', () => {
    const target = { left: 500, top: 40, width: 40, height: 32 };
    const far = { left: 10, top: 600, width: 40, height: 32 };
    expect(placeTooltip(target, TIP, WINDOW, 'bottom', [far])).toEqual(
      placeTooltip(target, TIP, WINDOW)
    );
  });
});
