/**
 * Keeps the open menu where it covers nothing being read, at whatever size it
 * turns out to be: it opens at once with its rows, and the cite, the counts and
 * the source-label box arrive after. Room for those is allowed for from the
 * start, so the menu does not hop to another side as they land.
 */

import { useLayoutEffect, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import type { SelectionArea } from '../../components/viewer/selection-anchor';
import { placeMenu } from '../../components/viewer/selection-place';

/** Wide enough for a cite with its source label, and a sentence of caution, to wrap in two lines. */
const MENU_WIDTH = 288;
/** The rows, with a cite, a count and a sentence of caution. */
const ROOM = 248;

export function useMenuSpot(
  ref: RefObject<HTMLDivElement | null>,
  area: SelectionArea
): CSSProperties {
  const [height, setHeight] = useState(ROOM);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = (): void => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  const room = Math.max(ROOM, height);
  const { left, top } = placeMenu(area, { width: MENU_WIDTH, height: room });
  // Above the selection the menu sits on it, so the spare room is left over the top of it.
  const isAbove =
    area.selected.length > 0 && top + room <= Math.min(...area.selected.map((box) => box.top));
  return { left, top: isAbove ? top + room - height : top, width: MENU_WIDTH };
}
