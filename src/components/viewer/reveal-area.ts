/**
 * Bringing one spot on a page into view – a find hit low on a page must not
 * sit below the bottom edge after "next". The page is scrolled to first (that
 * mounts it); once it is drawn, the spot itself is moved to a little above the
 * middle of the scroll viewport. The find strip sits above the viewport, never
 * over it, so the viewport's own box is the visible area.
 */

import type { Box } from './page-geometry';

/** Where the spot's centre lands, as a share of the viewport's height from its top. */
const TARGET_SHARE = 0.4;
/** A page normally mounts within a frame or two; give up quietly after this. */
const MAX_FRAMES = 12;

interface Span {
  top: number;
  height: number;
}

/** How far to scroll so `spot` sits at the target line of `view` (client pixels). */
export function scrollDeltaFor(view: Span, spot: Span): number {
  const spotCentre = spot.top + spot.height / 2;
  return spotCentre - (view.top + view.height * TARGET_SHARE);
}

/**
 * Waits for `locate` to find the spot on screen, then scrolls `element` to it.
 * Returns a cancel function for the pending frames.
 */
export function revealWhenDrawn(element: HTMLElement, locate: () => Box | null): () => void {
  let frame = 0;
  let handle = requestAnimationFrame(function step() {
    const spot = locate();
    if (spot === null) {
      frame += 1;
      if (frame < MAX_FRAMES) handle = requestAnimationFrame(step);
      return;
    }
    const view = element.getBoundingClientRect();
    element.scrollTop += scrollDeltaFor(view, spot);
  });
  return () => cancelAnimationFrame(handle);
}
