/**
 * The viewer's share of the keyboard: Home and End, and the View menu's zoom,
 * fit and focus commands (view-commands.ts), wired to THIS viewer while it is
 * the one on screen.
 *
 * Home and End are handled here, not as menu accelerators, because a menu key
 * fires whatever has focus and these have to keep moving the caret in a text
 * box. The listener sits on the window, which React's own handlers reach
 * first, so a panel that uses the key itself (and says so) is left alone.
 */

import { useEffect } from 'react';
import type { RefObject } from 'react';
import { attachViewCommands, pageForKey } from './view-commands';
import type { ViewerState } from './use-viewer-state';

export function useViewKeys(
  view: Pick<ViewerState, 'goToPage' | 'setFitMode' | 'setZoom'>,
  pageCount: number,
  scrollRef: RefObject<HTMLDivElement | null>
): void {
  const { goToPage, setFitMode, setZoom } = view;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const page = pageForKey(event, pageCount);
      if (page === null) return;
      event.preventDefault();
      goToPage(page);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPage, pageCount]);

  useEffect(
    () =>
      attachViewCommands({
        setFitMode,
        setZoom,
        focusPages: () => scrollRef.current?.focus({ preventScroll: true }),
      }),
    [scrollRef, setFitMode, setZoom]
  );
}
