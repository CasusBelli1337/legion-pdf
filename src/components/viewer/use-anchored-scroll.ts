/**
 * Keeps the line the attorney is reading where it is when a strip appears or
 * goes above the page – the redaction banner, the signed-PDF banner, the
 * hidden-information checklist. Each one pushes the viewer's top edge down (or
 * lets it back up); left alone the page would jump by the strip's height in the
 * middle of a sentence. The viewer scrolls by exactly that height instead, the
 * way a browser's own scroll anchoring does.
 *
 * At the very top of the document nothing is moved: there the first lines (a
 * caption, a title) matter more than a steady view, and a browser does the same.
 */

import { useEffect, type RefObject } from 'react';

/** How far to scroll so the content stays put when the viewer's top edge moved. */
export function anchorShift(oldTop: number, newTop: number, scrollTop: number): number {
  const moved = newTop - oldTop;
  if (moved === 0 || scrollTop <= 0) return 0;
  // Never scroll above the start of the document.
  return Math.max(moved, -scrollTop);
}

export function useAnchoredScroll(scrollRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    let top = scroller.getBoundingClientRect().top;
    const observer = new ResizeObserver(() => {
      const next = scroller.getBoundingClientRect().top;
      const shift = anchorShift(top, next, scroller.scrollTop);
      top = next;
      if (shift !== 0) scroller.scrollTop += shift;
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollRef]);
}
