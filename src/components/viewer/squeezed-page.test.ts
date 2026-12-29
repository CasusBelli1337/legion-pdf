/**
 * A page wider than the window is squeezed into it, its picture with it. What the
 * attorney points at is the picture: a redaction box used to land beside the word.
 */

import { describe, expect, it } from 'vitest';
import { pdfRectToLocalBox, shownTransform, type PageGeometry } from './page-geometry';
import { ViewerController } from './viewer-controller';

const WIDE = { width: 1224, height: 792 };
/** An element `width` by `height` on screen, 100 from the left and 20 from the top. */
function elementOf(width: number, height: number): HTMLElement {
  const rect = { left: 100, top: 20, width, height };
  return { getBoundingClientRect: () => rect } as unknown as HTMLElement;
}
const UPRIGHT: PageGeometry = {
  size: WIDE,
  scale: 1,
  transform: [1, 0, 0, -1, 0, 792],
  element: elementOf(612, 792),
};
/** The same sheet turned a quarter, as pdf.js turns it, squeezed to a third of its height. */
const TURNED: PageGeometry = {
  size: { width: 792, height: 1224 },
  scale: 2,
  transform: [0, 2, 2, 0, 0, 0],
  element: elementOf(1584, 816),
};

describe('a page that is not shown in its own proportions', () => {
  it('a point on the picture is the point on the page it shows', () => {
    const controller = new ViewerController();
    controller.setGeometry(1, UPRIGHT);
    // Three quarters across and a quarter down the box: the same of the sheet.
    expect(controller.clientToPdf(1, { x: 100 + 459, y: 20 + 198 })).toEqual({ x: 918, y: 594 });
    expect(controller.pdfToClient(1, { x: 918, y: 594 })).toEqual({ x: 559, y: 218 });
  });

  it('there and back on a turned page', () => {
    const controller = new ViewerController();
    controller.setGeometry(1, TURNED);
    const point = controller.clientToPdf(1, { x: 100 + 792, y: 20 + 204 });
    expect(point).toEqual({ x: 306, y: 396 });
    expect(controller.pdfToClient(1, { x: 306, y: 396 })).toEqual({ x: 892, y: 224 });
  });

  it('a mark is drawn over the words it covers', () => {
    const local = pdfRectToLocalBox(shownTransform(UPRIGHT, { width: 612, height: 792 }), {
      x: 918,
      y: 594,
      width: 100,
      height: 20,
    });
    expect(local).toEqual({ left: 459, top: 178, width: 50, height: 20 });
  });

  it('changes nothing on a page shown as it was drawn', () => {
    expect(shownTransform(UPRIGHT, WIDE)).toEqual(UPRIGHT.transform);
  });
});
