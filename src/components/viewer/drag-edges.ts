/**
 * Which page's empty paper a drag is over when it is not over a page at all:
 * in the grey beside or between pages, or right off the viewer – over the
 * status footer or the toolbar, where a hand ends up when it drags to the edge
 * of the window to scroll.
 *
 * Chromium answers "off the content" with the end (or start) of everything in
 * the DOM. The viewer keeps two pages beyond the window in the DOM, so a drag
 * let go over the footer selected, and highlighted, pages nobody had seen. The
 * point is brought back to the edge of what is on screen and snapped there.
 */

import { PAGE_ATTRIBUTE } from './text-layer-roles';

/** The viewer's scrolling page run (./pdf-viewer). */
export const PAGE_RUN_SELECTOR = '[data-page-run]';

export interface PagePoint {
  layer: HTMLElement;
  x: number;
  y: number;
}

/** The mounted layer of this page run a point outside every page is nearest to, going by height. */
function nearestLayer(layers: Iterable<HTMLElement>, run: Element, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const layer of layers) {
    if (!run.contains(layer)) continue;
    const { top, bottom } = layer.getBoundingClientRect();
    const away = y < top ? top - y : Math.max(0, y - bottom);
    if (away < least) [best, least] = [layer, away];
  }
  return best;
}

function at(layer: HTMLElement | null, x: number, y: number): PagePoint | null {
  return layer === null ? null : { layer, x, y };
}

/** The page level with a point in the grey beside or between the pages; null anywhere else. */
export function pageBeside(layers: Iterable<HTMLElement>, event: MouseEvent): PagePoint | null {
  const target = event.target instanceof Element ? event.target : null;
  const run = target?.closest(PAGE_RUN_SELECTOR) ?? null;
  // The run itself is its scrollbar; anything inside a page is that page's own business.
  if (target === null || run === null || target === run) return null;
  if (target.closest(`[${PAGE_ATTRIBUTE}]`) !== null) return null;
  return at(nearestLayer(layers, run, event.clientY), event.clientX, event.clientY);
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

/** A point brought back inside a box, a pixel in from the edge it left by. */
export function broughtInside(
  point: { x: number; y: number },
  box: { left: number; top: number; right: number; bottom: number }
): { x: number; y: number } {
  return {
    x: clamp(point.x, box.left + 1, box.right - 1),
    y: clamp(point.y, box.top + 1, box.bottom - 1),
  };
}

/**
 * For a drag that began in `run` and is now outside it: the page at the edge
 * of the screen nearest the pointer, and the point on that edge. Null while the
 * pointer is still inside the run.
 */
export function pageAtEdge(
  layers: Iterable<HTMLElement>,
  run: Element,
  event: MouseEvent
): PagePoint | null {
  const target = event.target instanceof Element ? event.target : null;
  if (target !== null && run.contains(target)) return null;
  const { x, y } = broughtInside(
    { x: event.clientX, y: event.clientY },
    run.getBoundingClientRect()
  );
  return at(nearestLayer(layers, run, y), x, y);
}
