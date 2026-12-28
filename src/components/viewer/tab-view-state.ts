/**
 * Per-tab view settings. Zoom, fit preset, and scroll page are a property of
 * the DOCUMENT, not the app: switching tabs and coming back must land where the
 * attorney left off. The app store carries only the active tab's numbers (the
 * status footer and the View menu read them), so the rest is kept here.
 */

/**
 * How the zoom follows the space it has (`fit-zoom.ts` decides each one):
 * 'auto' is a new document's view (fit width, capped), 'width' and 'page' are
 * the attorney's Fit width and Fit page, and 'none' is a zoom they named.
 */
export type FitMode = 'none' | 'auto' | 'width' | 'page';

export interface TabViewState {
  zoom: number;
  fitMode: FitMode;
  page: number;
  /**
   * How far into that page the top of the viewport sat, as a share of the
   * page's height (0 = its top edge). Zoom-independent, so the same spot comes
   * back at any scale — the page number alone lands the reader at the top of
   * the page, up to a full page away from where they were.
   */
  offset: number;
  /**
   * The page showing the most of itself (`currentPageIn`) – the footer's page
   * and "this page" to every page action. Often one past `page`, whose top
   * edge is still on screen.
   */
  current: number;
}

const DEFAULT_STATE: TabViewState = { zoom: 1, fitMode: 'auto', page: 1, offset: 0, current: 1 };

const states = new Map<string, TabViewState>();

export function readTabView(docId: string): TabViewState {
  return states.get(docId) ?? DEFAULT_STATE;
}

export function writeTabView(docId: string, patch: Partial<TabViewState>): TabViewState {
  const next = { ...readTabView(docId), ...patch };
  states.set(docId, next);
  return next;
}

/** Where a document about to open starts, when it is not the top of page 1. */
export function startTabViewAt(docId: string, spot: Pick<TabViewState, 'page' | 'offset'>): void {
  writeTabView(docId, { ...spot, current: spot.page });
}

/**
 * A document made out of another (a redacted copy, pages pulled out of it)
 * opens at the size the other was being read at: the page must not shrink or
 * grow under the attorney at the moment the result appears.
 */
export function startTabViewLike(docId: string, sourceId: string): void {
  const { zoom, fitMode } = readTabView(sourceId);
  writeTabView(docId, { zoom, fitMode });
}

/** Called when a tab closes, so a reopened file starts fresh. */
export function forgetTabView(docId: string): void {
  states.delete(docId);
}
