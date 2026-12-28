/**
 * The file being opened right now, by name, from the click until its tab
 * exists. Reading a big file, or having Word convert one, takes a moment; the
 * tab strip and the centre of the window name the file at once instead of
 * standing still.
 */

import { create } from 'zustand';

interface Opening {
  fileName: string | null;
}

export const useOpening = create<Opening>(() => ({ fileName: null }));

export function setOpening(fileName: string | null): void {
  useOpening.setState({ fileName });
}

/** The toolbar's busy line: the name, and the count when several were chosen. */
export function openingLine(fileName: string, index: number, of: number): string {
  return of === 1 ? `Opening ${fileName}…` : `Opening ${index} of ${of}: ${fileName}…`;
}
