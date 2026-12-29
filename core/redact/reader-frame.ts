/** A familiar shape can belong to a different page. Check the reader against the writer. */
import type { PDFPage } from 'pdf-lib';
import type { RasterFrame } from '@shared/types';
import { displaySize } from '../ocr/geometry';
import { PageFrameError, visibleFrame, type VisibleFrame } from '../page-frame';

export function frameOf(page: PDFPage) {
  const { objectNumber: num, generationNumber: gen } = page.ref;
  return { ...visibleFrame(page), ref: { num, gen } };
}
export type SourceFrame = ReturnType<typeof frameOf> & {
  photo?: { widthPx: number; heightPx: number };
};

const close = (a: number, b: number) => Math.abs(a - b) <= 0.001;

function corners({ x, y, width, height }: VisibleFrame['crop']) {
  return [x, y, x + width, y + height];
}

function same(a: number[], b: number[]) {
  return a.length === b.length && a.every((n, i) => close(n, b[i] ?? NaN));
}

/**
 * A page nobody marked is copied as it stands, so boxes that make no sense there
 * are no reason to refuse the others: null, and the copy must be as odd. Only a
 * misspelled box still stops the run, because the copy would lose it and show
 * what the page had cropped away.
 */
export function keptFrameOf(page: PDFPage): SourceFrame | null {
  try {
    return frameOf(page);
  } catch (error) {
    if (error instanceof PageFrameError && !error.misspelled) return null;
    throw error;
  }
}

/** Object numbers can change in a fresh file. The visible paper must stay put. */
export function samePaper(before: VisibleFrame | null, after: VisibleFrame | null): boolean {
  if (before === null || after === null) return before === after;
  return (
    before.rotation === after.rotation &&
    close(before.userUnit, after.userUnit) &&
    same(corners(before.media), corners(after.media)) &&
    same(corners(before.crop), corners(after.crop))
  );
}

function sameView(expected: SourceFrame, drawn: RasterFrame): boolean {
  return (
    drawn.ref?.num === expected.ref.num &&
    drawn.ref.gen === expected.ref.gen &&
    drawn.rotate === expected.rotation &&
    close(drawn.userUnit, expected.userUnit) &&
    same(corners(expected.crop), drawn.view)
  );
}

interface Photograph {
  widthPx: number;
  heightPx: number;
  frame?: RasterFrame;
}

/** The fractional viewport is the scale of the ink. Only the canvas is rounded up. */
export function agrees(expected: SourceFrame, picture: Photograph, dpi: number): boolean {
  const { frame, widthPx, heightPx } = picture;
  if (!frame || !sameView(expected, frame)) return false;
  const display = displaySize(expected.rotation, expected.crop);
  const scale = (dpi / 72) * expected.userUnit;
  return (
    close(frame.viewport.width, display.width * scale) &&
    close(frame.viewport.height, display.height * scale) &&
    widthPx === Math.ceil(frame.viewport.width) &&
    heightPx === Math.ceil(frame.viewport.height)
  );
}
