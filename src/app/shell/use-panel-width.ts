/**
 * The drag behind a panel splitter. Pointer capture so the drag survives the
 * pointer leaving the handle, the width written to localStorage as it settles,
 * and arrow keys for anyone not using a mouse.
 */

import { useCallback, useEffect, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  clampWidth,
  defaultWidth,
  hasSavedWidth,
  readWidth,
  widthFromDrag,
  writeWidth,
  type GrowDirection,
  type PanelSize,
} from './panel-size';
import { isPlainKey } from '@renderer/lib/keys';

const KEY_STEP = 16;

export interface PanelWidth {
  width: number;
  isDragging: boolean;
  /** Props for the splitter element itself. */
  onPointerDown(event: ReactPointerEvent<HTMLElement>): void;
  onDoubleClick(): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLElement>): void;
  min: number;
  max: number;
}

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function windowWidth(): number {
  return typeof window === 'undefined' ? 0 : window.innerWidth;
}

interface DragHandlers {
  /** Live width as the pointer moves; not written to storage until it stops. */
  onDrag(width: number): void;
  onSettle(width: number): void;
}

/**
 * Pointer capture on the handle itself, so the drag follows the pointer off
 * the four-pixel line and keeps going over the document and the panel alike.
 */
function beginDrag(
  event: ReactPointerEvent<HTMLElement>,
  measure: (clientX: number) => number,
  handlers: DragHandlers
): void {
  event.preventDefault();
  const handle = event.currentTarget;
  handle.setPointerCapture(event.pointerId);

  const onMove = (move: PointerEvent): void => handlers.onDrag(measure(move.clientX));
  const onUp = (up: PointerEvent): void => {
    handle.releasePointerCapture(up.pointerId);
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onUp);
    handlers.onSettle(measure(up.clientX));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
  handle.addEventListener('pointercancel', onUp);
}

/**
 * Until the attorney sets a width, the panel keeps the default for the window
 * it is in: the app can start small and be maximised onto a 2560-wide screen.
 */
function useWindowDefault(size: PanelSize, chosen: boolean, setWidth: (width: number) => void) {
  useEffect(() => {
    if (chosen) return undefined;
    const follow = (): void => setWidth(defaultWidth(size, windowWidth()));
    follow();
    window.addEventListener('resize', follow);
    return () => window.removeEventListener('resize', follow);
  }, [chosen, setWidth, size]);
}

export function usePanelWidth(size: PanelSize, grow: GrowDirection): PanelWidth {
  // Read once, during the first render: the saved width is on screen in the
  // first frame rather than snapping into place after an effect.
  const [width, setWidth] = useState(() => readWidth(size, storage(), windowWidth()));
  const [isDragging, setDragging] = useState(false);
  const [chosen, setChosen] = useState(() => hasSavedWidth(size, storage()));
  useWindowDefault(size, chosen, setWidth);

  const apply = useCallback(
    (next: number) => {
      setWidth(next);
      setChosen(true);
      writeWidth(size, storage(), next);
    },
    [size]
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const from = { x: event.clientX, width };
      const measure = (clientX: number): number =>
        widthFromDrag(size, grow, from.width, clientX - from.x);
      setDragging(true);
      beginDrag(event, measure, {
        onDrag: setWidth,
        onSettle: (settled) => {
          setDragging(false);
          apply(settled);
        },
      });
    },
    [apply, grow, size, width]
  );

  const onDoubleClick = useCallback(() => apply(defaultWidth(size, windowWidth())), [apply, size]);

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!isPlainKey(event, 'ArrowLeft', 'ArrowRight')) return;
      const step = event.key === 'ArrowLeft' ? -KEY_STEP : KEY_STEP;
      event.preventDefault();
      apply(clampWidth(size, width + (grow === 'left' ? -step : step)));
    },
    [apply, grow, size, width]
  );

  return {
    width,
    isDragging,
    onPointerDown,
    onDoubleClick,
    onKeyDown,
    min: size.min,
    max: size.max,
  };
}
