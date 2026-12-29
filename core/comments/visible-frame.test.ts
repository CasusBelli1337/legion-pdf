import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { it, expect } from 'vitest';
import {
  inkBounds,
  picture,
  screenBox,
  sheetBytes,
  sheets,
  viewportOf,
} from '../ops/visible-frame.testkit';
import { addComment, addTextComment } from './index';

async function popup(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const annotation = doc.getPage(0).node.Annots()?.lookup(1, PDFDict);
  expect(annotation?.get(PDFName.of('Subtype'))).toBe(PDFName.of('Popup'));
  const rect = annotation?.lookup(PDFName.of('Rect'), PDFArray).asRectangle();
  if (!rect) throw new Error('Missing popup.');
  const view = await viewportOf(bytes);
  const box = screenBox(view, rect);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(view.width);
  expect(box.bottom).toBeLessThanOrEqual(view.height);
}

it.each([...sheets, { name: 'small crop', crop: [35, 280, 200, 370] }])(
  'keeps notes, highlights and popup windows on the visible paper – $name',
  async (spec) => {
    const bytes = await sheetBytes(spec);
    const view = await viewportOf(bytes);
    const [left, bottom, right, top] = view.viewBox as [number, number, number, number];
    const common = { page: 1, author: 'Reader', text: 'Check' };
    const note = await addComment(bytes, { ...common, at: { x: right - 1, y: bottom + 1 } });
    const expected = screenBox(view, { x: right - 20, y: bottom, width: 20, height: 20 });
    const icon = inkBounds(await picture(note.bytes));
    expect(icon.left).toBeGreaterThanOrEqual(expected.left);
    expect(icon.right).toBeLessThanOrEqual(expected.right);
    expect(icon.top).toBeGreaterThanOrEqual(expected.top);
    expect(icon.bottom).toBeLessThanOrEqual(expected.bottom);
    await popup(note.bytes);
    const quad = { x: left + 3, y: top - 24, width: 60, height: 20 };
    const highlight = await addTextComment(bytes, { ...common, quote: 'Dune', quads: [quad] });
    expect(inkBounds(await picture(highlight.bytes))).toEqual(screenBox(view, quad));
    await popup(highlight.bytes);
  }
);
