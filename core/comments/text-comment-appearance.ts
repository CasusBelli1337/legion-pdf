/**
 * The highlight's normal appearance: one filled box per selected line, painted
 * in MULTIPLY so the words show through dark. The form's bounding box is the
 * annotation's /Rect in page space, so the boxes are drawn at their page
 * coordinates and the identity matrix maps them straight onto the page – the
 * way Acrobat writes its own highlight appearances.
 */

import {
  PDFName,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  setGraphicsState,
} from 'pdf-lib';
import type { PDFContext, PDFRef } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import type { RectArray } from './note-appearance';

const BLEND_STATE = 'GSMultiply';

export function highlightAppearance(
  context: PDFContext,
  rect: RectArray,
  quads: readonly PdfRect[],
  color: readonly [number, number, number]
): PDFRef {
  const blend = context.obj({ Type: 'ExtGState', BM: 'Multiply' });
  const [red, green, blue] = color;
  const operators = [
    pushGraphicsState(),
    setGraphicsState(BLEND_STATE),
    setFillingRgbColor(red, green, blue),
    ...quads.map((quad) => rectangle(quad.x, quad.y, quad.width, quad.height)),
    fill(),
    popGraphicsState(),
  ];
  const resources = context.obj({});
  const states = context.obj({});
  states.set(PDFName.of(BLEND_STATE), context.register(blend));
  resources.set(PDFName.of('ExtGState'), states);
  const stream = context.formXObject(operators, { BBox: context.obj(rect), Resources: resources });
  return context.register(stream);
}
