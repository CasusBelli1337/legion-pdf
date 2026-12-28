/**
 * The editor note's place on screen (`noteSpot`), from what only the browser
 * knows: how big the note came out, and how much grey there is beside the page.
 * Measured before paint, so the note never shows in one place and jumps.
 */

import { useLayoutEffect, useState, type RefObject } from 'react';
import type { Box } from '@renderer/components/viewer';
import { noteSpot, type NoteSpot } from './note-spot';

interface Size {
  width: number;
  height: number;
}

interface Gutter {
  left: number;
  right: number;
}

/** A first guess for the note before it has been measured: one line of each kind. */
const GUESS: Size = { width: 448, height: 44 };
const NO_GUTTER: Gutter = { left: 0, right: 0 };

/**
 * The clear space either side of the page, read off the page's row in the
 * viewer (`[data-page]` and the row that centres it). None when there is no
 * such row, so the note stays on the page.
 */
function gutterOf(element: HTMLElement): Gutter {
  const page = element.closest('[data-page]');
  const row = page?.parentElement;
  if (page === null || page === undefined || row === null || row === undefined) return NO_GUTTER;
  const pageBox = page.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  return { left: pageBox.left - rowBox.left, right: rowBox.right - pageBox.right };
}

function same<T extends object>(a: T, b: T): boolean {
  return Object.keys(a).every((key) => a[key as keyof T] === b[key as keyof T]);
}

/**
 * Measured when the note or the page's row changes size (the note's words as
 * the attorney types, the row as the window does) and when the zoom changes
 * the page. A note wrapped narrower to fit beside the page keeps the width it
 * would have had on its own, so it widens again when there is room.
 */
export function useNoteSpot(
  noteRef: RefObject<HTMLDivElement | null>,
  frame: Box,
  others: readonly Box[],
  page: Size
): NoteSpot {
  const [note, setNote] = useState<Size>(GUESS);
  const [gutter, setGutter] = useState<Gutter>(NO_GUTTER);
  useLayoutEffect(() => {
    const element = noteRef.current;
    if (element === null) return;
    const measure = (): void => {
      const narrowed = element.style.maxWidth !== '';
      const beside = gutterOf(element);
      setNote((known) => {
        const width = narrowed ? known.width : element.offsetWidth;
        const measured = { width, height: element.offsetHeight };
        return same(known, measured) ? known : measured;
      });
      setGutter((known) => (same(known, beside) ? known : beside));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const row = element.closest('[data-page]')?.parentElement;
    if (row !== null && row !== undefined) observer.observe(row);
    return () => observer.disconnect();
  }, [noteRef, page.width, page.height]);
  return noteSpot({ frame, note, others, page, gutter });
}
