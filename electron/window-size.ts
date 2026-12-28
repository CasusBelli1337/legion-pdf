/**
 * How big the window opens, and how small it may get, on the screen it is on.
 *
 * A 1366x768 laptop at 125% scaling leaves about 1093x566 for a window once the
 * taskbar has its share. A minimum larger than that puts the window's own edges
 * and buttons off the screen, with no way to bring them back.
 */

interface Size {
  width: number;
  height: number;
}

export interface WindowSize extends Size {
  minWidth: number;
  minHeight: number;
}

const PREFERRED: Size = { width: 1400, height: 900 };

/** The smallest window every control has been checked in (docs/references/hardware.md). */
export const SMALLEST: Size = { width: 960, height: 540 };

export function windowSizeFor(workArea: Size): WindowSize {
  return {
    width: Math.min(PREFERRED.width, workArea.width),
    height: Math.min(PREFERRED.height, workArea.height),
    // Smaller still on a screen that cannot show even that (150% scaling, a tablet).
    minWidth: Math.min(SMALLEST.width, workArea.width),
    minHeight: Math.min(SMALLEST.height, workArea.height),
  };
}
