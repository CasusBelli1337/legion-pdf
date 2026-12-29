/**
 * What a sticky note looks like in the file: a small speech-bubble icon drawn
 * as the annotation's own appearance stream (/AP /N), plus /Name /Comment so a
 * viewer that prefers its standard icons draws its own instead. Either way a
 * reader that never heard of this app shows a note where the attorney put it.
 *
 * Also the geometry: the icon's /Rect hangs from the clicked point (its
 * top-left corner, as Acrobat places one) and is nudged back onto the page
 * near an edge; the popup window the reader opens sits beside it.
 */

import {
  PDFName,
  appendBezierCurve,
  closePath,
  fillAndStroke,
  lineTo,
  moveTo,
  setFillingRgbColor,
  setLineWidth,
  setStrokingGrayscaleColor,
  stroke,
} from 'pdf-lib';
import type { PDFContext, PDFDict, PDFOperator, PDFRef } from 'pdf-lib';
import type { PdfPoint } from '@shared/types';

/** Icon side in points — Acrobat's own note icon is about this size. */
export const NOTE_ICON_SIZE = 20;
/** The yellow every paper sticky note wears, as PDF RGB. */
export const NOTE_COLOR: readonly [number, number, number] = [1, 0.92, 0.23];
/** The standard icon name readers draw when they ignore the appearance stream. */
export const NOTE_ICON_NAME = 'Comment';

const POPUP_WIDTH = 220;
const POPUP_HEIGHT = 120;
const POPUP_GAP = 6;

export interface PageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** [llx, lly, urx, ury] as /Rect stores it. */
export type RectArray = [number, number, number, number];

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, Math.max(low, high)));
}

/** The icon rect, top-left at the click, kept wholly on the page. */
export function iconRect(box: PageBox, at: PdfPoint): RectArray {
  const side = Math.min(NOTE_ICON_SIZE, box.width, box.height);
  const left = clamp(at.x, box.x, box.x + box.width - side);
  const top = clamp(at.y, box.y + side, box.y + box.height);
  return [left, top - side, left + side, top];
}

/** The popup window beside the icon: to its right, or to its left near the edge. */
export function popupRect(box: PageBox, icon: RectArray): RectArray {
  const [left, , right, top] = icon;
  const width = Math.min(POPUP_WIDTH, box.width);
  const height = Math.min(POPUP_HEIGHT, box.height);
  const fitsRight = right + POPUP_GAP + width <= box.x + box.width;
  const x = fitsRight
    ? right + POPUP_GAP
    : clamp(left - POPUP_GAP - width, box.x, box.x + box.width - width);
  const y = clamp(top, box.y + height, box.y + box.height);
  return [x, y - height, x + width, y];
}

/** The speech bubble: body with rounded corners, a tail at bottom-left. */
function bubbleOutline(): PDFOperator[] {
  return [
    moveTo(3.5, 18.5),
    lineTo(16.5, 18.5),
    appendBezierCurve(17.6, 18.5, 18.5, 17.6, 18.5, 16.5),
    lineTo(18.5, 8),
    appendBezierCurve(18.5, 6.9, 17.6, 6, 16.5, 6),
    lineTo(9, 6),
    lineTo(4.5, 1.5),
    lineTo(5.5, 6),
    lineTo(3.5, 6),
    appendBezierCurve(2.4, 6, 1.5, 6.9, 1.5, 8),
    lineTo(1.5, 16.5),
    appendBezierCurve(1.5, 17.6, 2.4, 18.5, 3.5, 18.5),
    closePath(),
  ];
}

/** Three "lines of writing" inside the bubble. */
function writingLines(): PDFOperator[] {
  return [
    moveTo(4.5, 15),
    lineTo(15.5, 15),
    moveTo(4.5, 12.25),
    lineTo(15.5, 12.25),
    moveTo(4.5, 9.5),
    lineTo(12, 9.5),
  ];
}

export function noteIconOperators(): PDFOperator[] {
  const [red, green, blue] = NOTE_COLOR;
  return [
    setFillingRgbColor(red, green, blue),
    setStrokingGrayscaleColor(0.2),
    setLineWidth(1),
    ...bubbleOutline(),
    fillAndStroke(),
    setLineWidth(0.9),
    ...writingLines(),
    stroke(),
  ];
}

/** Registers the icon as a form XObject sized to the icon rect; returns its ref. */
export function registerNoteAppearance(context: PDFContext): PDFRef {
  const stream = context.formXObject(noteIconOperators(), {
    BBox: context.obj([0, 0, NOTE_ICON_SIZE, NOTE_ICON_SIZE]),
    Resources: context.obj({}),
  });
  return context.register(stream);
}

/** /AP << /N ref >> — the normal appearance is the only one a note needs. */
export function appearanceDictionary(context: PDFContext, appearance: PDFRef): PDFDict {
  const dict = context.obj({});
  dict.set(PDFName.of('N'), appearance);
  return dict;
}
