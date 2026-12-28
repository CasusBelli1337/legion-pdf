/**
 * Turning a scroll offset into "page 5, four tenths of the way down" and back.
 * Pure arithmetic over the virtualizer's measured rows, so the tab-switch rule
 * — come back to the SAME SPOT, not the top of the same page — is unit tested.
 */

import type { ViewPosition } from './page-restore';

/** One measured page row: where it starts in the scroll run and how tall it is. */
export interface PageRow {
  index: number;
  start: number;
  size: number;
}

/** The position under the viewport's top edge, from the rows currently measured. */
export function positionAt(scrollTop: number, rows: readonly PageRow[]): ViewPosition | null {
  const row = rows.find((candidate) => candidate.start + candidate.size > scrollTop + 8);
  if (row === undefined) return null;
  const offset = row.size > 0 ? (scrollTop - row.start) / row.size : 0;
  return { page: row.index + 1, offset: Math.min(1, Math.max(0, offset)) };
}

/** The scroll viewport, in the same pixels the rows are measured in. */
export interface Viewport {
  top: number;
  height: number;
  /** The whole scroll run's height; at its end the last page is the one on screen. */
  scrollHeight: number;
}

function visibleArea(row: PageRow, view: Viewport, widthOf: (index: number) => number): number {
  const shown =
    Math.min(row.start + row.size, view.top + view.height) - Math.max(row.start, view.top);
  return Math.max(0, shown) * widthOf(row.index);
}

/**
 * The page the attorney is looking at – what the footer shows and what "this
 * page" means to Add bookmark, Stamp page on screen and the page tools. It is
 * the page showing the most of itself (tie: the earlier one), except at the
 * very ends of a scrolling document, where the first or last page on screen
 * wins: a short last page under a tall one could otherwise never be current.
 * A page the attorney just went to (thumbnail, Go to page, End) stays current
 * while any of it is on screen, even where the scroll could not put it on top.
 * The top-edge position above stays the anchor for coming back to a spot.
 */
export function currentPageIn(
  view: Viewport,
  rows: readonly PageRow[],
  options: { widthOf?: (index: number) => number; asked?: number | null } = {}
): number | null {
  const widthOf = options.widthOf ?? (() => 1);
  const shown = rows.filter((row) => visibleArea(row, view, widthOf) > 0);
  const first = shown[0];
  const last = shown.at(-1);
  if (first === undefined || last === undefined) return null;
  const asked = shown.find((row) => row.index + 1 === options.asked);
  const edge = edgeRow(view, first, last);
  const best = asked ?? edge ?? largest(shown, (row) => visibleArea(row, view, widthOf));
  return best.index + 1;
}

/** At the very top or bottom of a document that scrolls, the page at that end. */
function edgeRow(view: Viewport, first: PageRow, last: PageRow): PageRow | null {
  if (view.scrollHeight <= view.height + 1) return null;
  if (view.top <= 0) return first;
  return view.top + view.height >= view.scrollHeight - 1 ? last : null;
}

/** The row with the most of `measure`; on a tie, the earlier one. */
function largest(rows: readonly PageRow[], measure: (row: PageRow) => number): PageRow {
  return rows.reduce((best, row) => (measure(row) > measure(best) ? row : best));
}

/** The scroll offset that puts `position` under the viewport's top edge. */
export function scrollTopFor(position: ViewPosition, row: PageRow): number {
  return Math.max(0, row.start + Math.min(1, Math.max(0, position.offset)) * row.size);
}
