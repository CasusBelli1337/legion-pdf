/**
 * The one decision behind every automatic zoom: what a newly opened document
 * shows, what Fit width and Fit page mean, and what happens to the zoom when a
 * panel opens or closes beside the page (Acrobat's rules).
 *
 * - A new document opens fitted to the width, but never past a comfortable
 *   reading size: on a 2560-pixel monitor a Letter page filling the width is
 *   nearly 400% – a few lines of huge type, with the foot of the page (where a
 *   stamp goes) far below the fold. The page is centred instead.
 * - Fit width and Fit page, chosen by the attorney, fill the space uncapped.
 * - A zoom the attorney names (a percentage, the zoom buttons, Ctrl+wheel,
 *   Actual size) is theirs: no panel or window change moves it.
 */

import type { PageSize } from '@shared/types';
import { fitPageZoom, fitWidthZoom } from './page-geometry';
import type { FitMode } from './tab-view-state';

/** The largest zoom a newly opened document is given: 150%, a page about 918 pixels wide. */
export const AUTO_FIT_MAX_ZOOM = 1.5;

/** Page padding plus the scrollbar, so a fitted page never triggers a sideways scroll. */
export const FIT_GUTTER = 56;

/** The scroll box the page is fitted into, in CSS pixels. */
export interface FitBox {
  width: number;
  height: number;
}

/**
 * The zoom `mode` asks for in `box`, or null when the mode is a zoom the
 * attorney chose – which nothing but the attorney changes.
 */
export function fitZoomFor(mode: FitMode, box: FitBox, size: PageSize): number | null {
  switch (mode) {
    case 'none':
      return null;
    case 'auto':
      return Math.min(fitWidthZoom(box.width, size, FIT_GUTTER), AUTO_FIT_MAX_ZOOM);
    case 'width':
      return fitWidthZoom(box.width, size, FIT_GUTTER);
    case 'page':
      return fitPageZoom(box.width, box.height, size, FIT_GUTTER);
  }
}
