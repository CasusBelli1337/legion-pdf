import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import {
  picture,
  inkBounds,
  sheetBytes,
  sheets,
  viewportOf,
} from '@core/ops/visible-frame.testkit';
import { readUnseen } from './unseen-pages';

it.each(sheets)('measures a Word layout from the corner pdf.js drew – $name', async (spec) => {
  const view = await viewportOf(await sheetBytes(spec));
  const [x, y] = view.viewBox as [number, number];
  const bytes = await sheetBytes(spec, (p) => p.drawRectangle({ x, y, width: 10, height: 10 }));
  const { originOf } = await readUnseen(bytes);
  expect(originOf(1)).toEqual({ x, y });
  const [a, b] = view.convertToViewportPoint(originOf(1).x, originOf(1).y) as [number, number];
  const ink = inkBounds(await picture(bytes));
  expect([ink.left, ink.right]).toContain(a);
  expect([ink.top, ink.bottom]).toContain(b);
});

it('a page cropped off its own sheet is exported whole, as the viewer shows it', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([120, 100]).drawText('Sample', { x: 10, y: 30, size: 12 });
  doc.addPage([120, 100]).setCropBox(150, 25, 20, 20);
  const word = await readUnseen(await doc.save());
  expect(word.unchecked).toEqual([]);
  expect(word.originOf(1)).toEqual({ x: 0, y: 0 });
  expect(word.originOf(2)).toEqual({ x: 0, y: 0 });
});
