import { describe, expect, it } from 'vitest';
import { AUTO_FIT_MAX_ZOOM, FIT_GUTTER, fitZoomFor } from './fit-zoom';
import { forgetTabView, readTabView } from './tab-view-state';

const LETTER = { width: 612, height: 792 };
/** The scroll box on a 2560 x 1400 window with nothing open beside the page. */
const WIDE = { width: 2450, height: 1290 };
/** The same window with the All tools pane open. */
const WIDE_WITH_PANE = { width: 2126, height: 1290 };
/** The 1100 x 700 minimum window with the All tools pane open. */
const SMALL_WITH_PANE = { width: 680, height: 590 };

const widthFit = (box: { width: number }): number => (box.width - FIT_GUTTER) / LETTER.width;

describe('the zoom a newly opened document gets', () => {
  it('starts in the capped fit, not Fit width', () => {
    forgetTabView('fresh');
    expect(readTabView('fresh').fitMode).toBe('auto');
  });

  it('stops at a comfortable size on a very wide window, where fitting the width is near 400%', () => {
    expect(widthFit(WIDE)).toBeGreaterThan(3.9);
    expect(fitZoomFor('auto', WIDE, LETTER)).toBe(AUTO_FIT_MAX_ZOOM);
    expect(AUTO_FIT_MAX_ZOOM).toBe(1.5);
  });

  it('fits the width when that is under the cap', () => {
    expect(fitZoomFor('auto', SMALL_WITH_PANE, LETTER)).toBeCloseTo(widthFit(SMALL_WITH_PANE), 6);
    expect(fitZoomFor('auto', SMALL_WITH_PANE, LETTER)).toBeLessThan(AUTO_FIT_MAX_ZOOM);
  });
});

describe('Fit width and Fit page, chosen by the attorney', () => {
  it('Fit width fills the width with no cap', () => {
    expect(fitZoomFor('width', WIDE, LETTER)).toBeCloseTo(widthFit(WIDE), 6);
  });

  it('Fit page shows the whole page, whichever side is tighter', () => {
    expect(fitZoomFor('page', WIDE, LETTER)).toBeCloseTo((WIDE.height - FIT_GUTTER) / 792, 6);
    expect(fitZoomFor('page', SMALL_WITH_PANE, LETTER)).toBeCloseTo(
      Math.min(widthFit(SMALL_WITH_PANE), (SMALL_WITH_PANE.height - FIT_GUTTER) / 792),
      6
    );
  });
});

describe('a panel opening or closing beside the page', () => {
  it('never changes a zoom the attorney named', () => {
    expect(fitZoomFor('none', WIDE, LETTER)).toBeNull();
    expect(fitZoomFor('none', WIDE_WITH_PANE, LETTER)).toBeNull();
  });

  it('leaves the capped opening view where it is on a wide window', () => {
    expect(fitZoomFor('auto', WIDE_WITH_PANE, LETTER)).toBe(fitZoomFor('auto', WIDE, LETTER));
  });

  it('refits Fit width to the space that is left', () => {
    const shut = fitZoomFor('width', WIDE, LETTER) ?? 0;
    const open = fitZoomFor('width', WIDE_WITH_PANE, LETTER) ?? 0;
    expect(open).toBeLessThan(shut);
    expect(open).toBeCloseTo(widthFit(WIDE_WITH_PANE), 6);
  });
});
