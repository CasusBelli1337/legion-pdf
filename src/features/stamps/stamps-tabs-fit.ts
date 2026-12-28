/**
 * Whether the five Stamps tabs fit on one row by name, measured rather than
 * guessed: a hidden probe row holds every name, the bar is the room there is.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { TAB } from '@renderer/components/panel';

/** Every tab's box; the probe row measures names in the same box. */
export const TAB_SHAPE = `${TAB.base} inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap`;

/**
 * Whether every name fits the row, from the real widths: the probe holds all
 * five names, the bar is the room there is. Measured before paint and again
 * whenever either changes size (a pane drag, the font arriving).
 */
export function useTabsFit() {
  const barRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const probe = probeRef.current;
    if (bar === null || probe === null) return;
    const check = (): void => {
      const style = getComputedStyle(bar);
      const room = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setFits(probe.scrollWidth <= room);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(bar);
    observer.observe(probe);
    return () => observer.disconnect();
  }, []);
  return { barRef, probeRef, fits };
}
