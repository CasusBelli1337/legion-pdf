/**
 * Whether a scan's recognition fits in the memory that is free, decided before
 * it is started and again before the text is written. Pure, so it is tested
 * from a table; the figures come from measured runs (docs/references/hardware.md).
 */

const MB = 1024 * 1024;

/** The new version of the file in the main process, and the window's copy while it swaps. */
const COPIES_WHILE_WRITING = 2;
/** Word boxes, their packed text and the parsed file's own objects. */
const BYTES_PER_PAGE = 0.25 * MB;
/** Always left over: below this Windows starts taking memory back from every program. */
export const KEPT_FREE_BYTES = 300 * MB;

/** Under this much, with one page being read, going on would push the machine to the edge. */
export const STOP_READING_BYTES = 200 * MB;

export interface ScanSize {
  fileBytes: number;
  pages: number;
}

/** Free memory needed to write the text layer and show the result. */
export function memoryToWrite({ fileBytes, pages }: ScanSize): number {
  return COPIES_WHILE_WRITING * fileBytes + pages * BYTES_PER_PAGE + KEPT_FREE_BYTES;
}

/** A measurement that failed says nothing, so it stops nobody. */
export function fitsIn(freeMemBytes: number, neededBytes: number): boolean {
  return !Number.isFinite(freeMemBytes) || freeMemBytes >= neededBytes;
}
