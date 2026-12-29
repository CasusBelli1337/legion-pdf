/** Where a form's fields are on its pages: a field can have a box on several. */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument, PDFField, PDFWidgetAnnotation } from 'pdf-lib';
import type { PageArea, PdfRect } from '@shared/types';

/** A box may name its corners in either order. */
function rectOf(widget: PDFWidgetAnnotation): PdfRect {
  const { x, y, width, height } = widget.getRectangle();
  return {
    x: Math.min(x, x + width),
    y: Math.min(y, y + height),
    width: Math.abs(width),
    height: Math.abs(height),
  };
}

/**
 * Every box of these fields on a page that shows it. Read from the pages' own lists
 * and not from the box's /P, which is optional and can be wrong.
 */
export function areasOf(document: PDFDocument, fields: readonly PDFField[]): PageArea[] {
  const boxes = new Map(
    fields.flatMap((field) => field.acroField.getWidgets().map((widget) => [widget.dict, widget]))
  );
  return document.getPages().flatMap(({ node }, index) => {
    const listed = document.context.lookup(node.get(PDFName.of('Annots')));
    if (!(listed instanceof PDFArray)) return [];
    return listed.asArray().flatMap((entry) => {
      const dict = document.context.lookup(entry);
      const widget = dict instanceof PDFDict ? boxes.get(dict) : undefined;
      return widget === undefined ? [] : [{ page: index + 1, rect: rectOf(widget) }];
    });
  });
}
