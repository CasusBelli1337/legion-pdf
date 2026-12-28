/**
 * Virtualized continuous scroll. Only the visible pages (plus a couple either
 * side) exist in the DOM, so a 2,000-page document scrolls like a short one.
 * This hook also keeps the store's page number honest and remembers where each
 * tab was left — the exact spot, not just the page: coming back to a tab must
 * land the reader where they were, and the page number alone is up to a whole
 * page off (the owner-reported tab-switch bug).
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import type { PdfRect } from '@shared/types';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { useAppStore } from '../../app/store';
import { pageBoxAt } from './page-geometry';
import { NOTHING_OWED, afterRestore, isPageOwed, onViewerRender } from './page-restore';
import type { RestoreState, ViewPosition } from './page-restore';
import { readTabView, writeTabView } from './tab-view-state';
import type { PageSizeIndex } from './use-page-sizes';
import { revealWhenDrawn } from './reveal-area';
import { currentPageIn, positionAt, scrollTopFor } from './view-position';
import type { ViewerController } from './viewer-controller';

/** Vertical space between pages (py-3 top and bottom). */
const PAGE_GAP = 24;

type PageVirtualizer = Virtualizer<HTMLDivElement, HTMLDivElement>;

export interface PageNavigation {
  virtualizer: PageVirtualizer;
  goToPage(page: number, area?: PdfRect): void;
}

interface NavigationOptions {
  docId: string;
  pageCount: number;
  zoom: number;
  sizes: PageSizeIndex;
  scrollRef: RefObject<HTMLDivElement | null>;
  controller: ViewerController;
  /**
   * False whenever the page run is not mounted — while the pdfjs document for a
   * new set of bytes loads. Every op swaps the bytes, so this goes false and
   * back on EVERY edit, not only on a tab switch.
   */
  isReady: boolean;
}

/** Scrolls so `position` sits under the top edge, on the rows as measured now. */
function scrollToPosition(
  virtualizer: PageVirtualizer,
  position: ViewPosition,
  pageCount: number
): void {
  const index = Math.min(Math.max(position.page, 1), Math.max(pageCount, 1)) - 1;
  // Asking for the offset measures the rows up to it, which fills the cache.
  const start = virtualizer.getOffsetForIndex(index, 'start')?.[0];
  const size = virtualizer.measurementsCache[index]?.size;
  if (start === undefined || size === undefined) {
    virtualizer.scrollToIndex(index, { align: 'start' });
    return;
  }
  virtualizer.scrollToOffset(scrollTopFor(position, { index, start, size }), { align: 'start' });
}

export function usePageNavigation(options: NavigationOptions): PageNavigation {
  const { controller, docId, isReady, pageCount, scrollRef, sizes, zoom } = options;
  const setCurrentPage = useAppStore((state) => state.setCurrentPage);

  // A row's height belongs to one zoom: keyed by it, the render that changes
  // the zoom already places every page at its new height (the virtualizer
  // re-reads its rows when the key function changes) – never old positions
  // with new page sizes, which showed as a jump when a panel refitted the page.
  const rowKey = useCallback((index: number) => `${index}@${zoom}`, [zoom]);
  // eslint-disable-next-line react-hooks/incompatible-library -- library-managed subscription: TanStack Virtual owns the store this reads, and its unmemoized getters are read during render only.
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: pageCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const size = sizes.sizeOf(index + 1);
      return size === null ? 800 : Math.round(pageBoxAt(size, zoom).height + PAGE_GAP);
    },
    getItemKey: rowKey,
    overscan: 2,
  });

  // The position is filed against the tab as it changes, never from an effect
  // watching the store: on a tab switch the store still holds the outgoing
  // tab's page for one render.
  const remember = useCallback(
    (position: ViewPosition, current: number) => {
      setCurrentPage(current);
      writeTabView(docId, { ...position, current });
    },
    [docId, setCurrentPage]
  );

  // The page last asked for by name stays current while it is on screen,
  // until the attorney scrolls by hand (see `currentPageIn`).
  const asked = useRef<number | null>(null);
  const cancelReveal = useRef<() => void>(() => undefined);
  const goToPage = useCallback(
    (page: number, area?: PdfRect) => {
      const target = Math.min(Math.max(Math.trunc(page), 1), Math.max(pageCount, 1));
      asked.current = target;
      remember({ page: target, offset: 0 }, target);
      virtualizer.scrollToIndex(target - 1, { align: 'start' });
      cancelReveal.current();
      const element = scrollRef.current;
      if (area === undefined || element === null) return;
      cancelReveal.current = revealWhenDrawn(element, () => controller.areaBox(target, area));
    },
    [controller, pageCount, remember, scrollRef, virtualizer]
  );

  const pending = usePendingPosition(docId, isReady, setCurrentPage);
  useMeasurement(virtualizer, zoom, sizes.version, docId, pageCount, pending.isOwed);
  useScrollTracking({ virtualizer, scrollRef, remember, isPageOwed: pending.isOwed, sizes, asked });
  useEffect(() => controller.attachScroller(goToPage), [controller, goToPage]);

  useRestore(virtualizer, pending, isReady, pageCount, sizes.version);

  return { virtualizer, goToPage };
}

/**
 * Come back to where the document was left — on a tab switch, and after every
 * byte swap, which unmounts the page run and drops the scroll to the top.
 * Page sizes have to be in before the scroll can land on the right spot, and
 * the rows are only MEASURED once they have been drawn at this zoom, so the
 * position is applied again over the next two frames before the viewer is
 * handed back to the reader (tracking stays off until then).
 */
function useRestore(
  virtualizer: PageVirtualizer,
  pending: PendingPosition,
  isReady: boolean,
  pageCount: number,
  sizesVersion: number
): void {
  useEffect(() => {
    if (!isReady || pageCount === 0 || sizesVersion === 0) return;
    const position = pending.peek();
    if (position === null) return;
    virtualizer.measure();
    scrollToPosition(virtualizer, position, pageCount);
    let frame = requestAnimationFrame(() => {
      scrollToPosition(virtualizer, position, pageCount);
      frame = requestAnimationFrame(() => {
        scrollToPosition(virtualizer, position, pageCount);
        pending.settle();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [isReady, pageCount, pending, sizesVersion, virtualizer]);
}

interface PendingPosition {
  /** The position still owed, or null when nothing is owed. */
  peek(): ViewPosition | null;
  /** The owed position has landed; the viewer is the reader's again. */
  settle(): void;
  /** True while a position is owed — any scroll then is the collapse, not the reader. */
  isOwed(): boolean;
}

/**
 * The position a re-mounted page run owes the attorney — ./page-restore holds
 * the rule and its tests; this is the ref that runs it. The capture happens in
 * the LAYOUT phase, before the collapsing container can fire its scroll event,
 * and the store's page number is set from memory in the same phase so the
 * footer never shows the previous tab's page.
 */
function usePendingPosition(
  docId: string,
  isReady: boolean,
  setCurrentPage: (page: number) => void
): PendingPosition {
  const state = useRef<RestoreState>(NOTHING_OWED);

  useLayoutEffect(() => {
    const remembered = readTabView(docId);
    const wasDocument = state.current.docId;
    state.current = onViewerRender(state.current, docId, isReady, {
      page: remembered.page,
      offset: remembered.offset,
    });
    if (wasDocument !== docId) setCurrentPage(remembered.current);
  }, [docId, isReady, setCurrentPage]);

  return useMemo(
    () => ({
      peek: () => state.current.owed,
      settle: () => {
        state.current = afterRestore(state.current);
      },
      isOwed: () => isPageOwed(state.current),
    }),
    []
  );
}

function useMeasurement(
  virtualizer: PageVirtualizer,
  zoom: number,
  sizesVersion: number,
  docId: string,
  pageCount: number,
  isOwed: () => boolean
): void {
  // A new batch of page sizes landed: re-estimate, but leave the scroll alone.
  useEffect(() => {
    virtualizer.measure();
  }, [sizesVersion, virtualizer]);

  // Zoom changed: the spot the attorney was reading must stay under the top
  // edge. It lands in the LAYOUT phase, before the new zoom is painted – from
  // a passive effect a refit showed a few frames at the old scroll, half a
  // page away. While a position is still owed (a tab switch refitting its
  // zoom), the restore effect lands it; here it would use the previous tab's.
  // The rows are only measured once drawn at the new zoom, and the virtualizer
  // nudges the scroll as they are – so the spot, read once, is landed again
  // over the next two frames (Fit page refitting to a landscape page you just
  // went to otherwise leaves the view on the page before).
  useLayoutEffect(() => {
    virtualizer.measure();
    if (isOwed() || pageCount === 0) return;
    const view = readTabView(docId);
    const land = (): void =>
      scrollToPosition(virtualizer, { page: view.page, offset: view.offset }, pageCount);
    land();
    let frame = requestAnimationFrame(() => {
      land();
      frame = requestAnimationFrame(land);
    });
    return () => cancelAnimationFrame(frame);
  }, [docId, isOwed, pageCount, virtualizer, zoom]);
}

interface ScrollTracking {
  virtualizer: PageVirtualizer;
  scrollRef: RefObject<HTMLDivElement | null>;
  remember(position: ViewPosition, current: number): void;
  isPageOwed(): boolean;
  sizes: PageSizeIndex;
  asked: RefObject<number | null>;
}

/** Input that moves the view by hand – after it, the page on screen is measured again. */
const HAND_SCROLL_EVENTS = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;

/**
 * The spot under the top edge of the viewport is where the attorney is
 * reading (the anchor a tab comes back to); the page showing the most of
 * itself is the page they are on.
 */
function useScrollTracking(tracking: ScrollTracking): void {
  const { asked, isPageOwed, remember, scrollRef, sizes, virtualizer } = tracking;
  // Read through a ref, never as an effect dependency: `sizes` is a new object
  // every render, and the virtualizer re-renders synchronously inside the very
  // scroll event this listener is waiting for. Re-attaching then would swap
  // the listener out mid-dispatch, and the page number would never move.
  const sizesRef = useRef(sizes);
  useEffect(() => {
    sizesRef.current = sizes;
  });
  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) return;
    const widthOf = (index: number): number => sizesRef.current.sizeOf(index + 1)?.width ?? 1;
    const onScroll = (): void => {
      // A scroll while the viewer still owes a position is the page run being
      // rebuilt, not the attorney reading; filing page 1 from it is the bug.
      if (isPageOwed()) return;
      const rows = virtualizer.getVirtualItems();
      const position = positionAt(element.scrollTop, rows);
      if (position === null) return;
      const view = {
        top: element.scrollTop,
        height: element.clientHeight,
        scrollHeight: element.scrollHeight,
      };
      const current = currentPageIn(view, rows, { widthOf, asked: asked.current });
      remember(position, current ?? position.page);
    };
    const byHand = (): void => {
      asked.current = null;
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    for (const name of HAND_SCROLL_EVENTS)
      element.addEventListener(name, byHand, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      for (const name of HAND_SCROLL_EVENTS) element.removeEventListener(name, byHand);
    };
  }, [asked, isPageOwed, remember, scrollRef, virtualizer]);
}
