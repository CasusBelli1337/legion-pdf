import { insertSlipSheet } from '../stamps/slip-sheet';
import { PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, it } from 'vitest';
import { buildFillableForm } from '../esign/fillable-form';
import { writeTextLayer } from '../ocr/text-layer';
import { extractTextItems } from '../ocr/pdfjs-extract.testkit';
import { inspectTextAt, replaceText } from '../edit';
import {
  inkBounds,
  picture,
  screenBox,
  sheetBytes,
  sheets,
  viewportOf,
} from './visible-frame.testkit';
import { annotate } from './scrub-plant.testkit';
import { setBookmarks } from './bookmarks';
import { insertBlankPages, insertPagesFrom } from './insert';
import { rotatePages } from './rotate';
import { difference } from './scrub-render-pixels';
import { removeHiddenText } from './scrub-text';
import { savePdf } from './pdf-io';

const rect = { x: 70, y: 220, width: 140, height: 30 };

it.each(sheets)(
  'places the e-sign guide and fillable field over the chosen rectangle – $name',
  async (spec) => {
    const bytes = await sheetBytes(spec);
    const box = screenBox(await viewportOf(bytes), rect);
    const signers = [{ id: 'a', name: 'Dune', email: 'dune@example.com' }];
    for (const kind of ['signature', 'name'] as const) {
      const field = { id: '1', kind, signerId: 'a', page: 1, rect, required: true };
      const form = await buildFillableForm(bytes, { signers, fields: [field] });
      const actual = inkBounds(await picture(form.bytes));
      for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
        expect(Math.abs(actual[edge] - box[edge])).toBeLessThanOrEqual(2);
      }
    }
  }
);

it.each(sheets)('aligns searchable text with the drawing – $name', async (spec) => {
  const bytes = await sheetBytes(spec, (p) => p.drawRectangle(rect));
  const source = await picture(bytes);
  const { left: x0, right: x1, top: y0, bottom: y1 } = inkBounds(source);
  const { widthPx, heightPx } = source;
  const words = [{ text: 'Dune', confidence: 99, box: { x0, y0, x1, y1 } }];
  const result = await writeTextLayer(bytes, [{ page: 1, words, widthPx, heightPx, blank: false }]);
  expect(difference(source, await picture(result.bytes), 0).count).toBe(0);
  const [word] = await extractTextItems(result.bytes, 1);
  if (word?.str !== 'Dune') throw new Error('No word on the drawing.');
  const view = await viewportOf(result.bytes);
  const [x, y] = view.convertToViewportPoint(word.x, word.y);
  expect(x).toBeCloseTo(x0);
  expect(y).toBeCloseTo(y1);
});

it.each(sheets)(
  'keeps links and bookmarks pointing to the drawn page after insertion – $name',
  async (spec) => {
    const linked = await sheetBytes(spec, (p) => {
      p.drawRectangle(rect);
      const index = p.doc.addPage([300, 300]);
      annotate(p.doc, index, {
        Subtype: 'Link',
        Rect: [10, 10, 80, 30],
        Dest: [p.ref, 'XYZ', 70, 220, null],
      });
    });
    const marked = await setBookmarks(linked, [{ title: 'Dune', page: 1, children: [] }]);
    const { bytes } = await insertBlankPages(marked.bytes, { atPage: 1, count: 1 });
    const task = getDocument({ data: bytes.slice(), verbosity: 0 });
    try {
      const doc = await task.promise;
      const [entry] = await doc.getOutline();
      const [link] = (await (await doc.getPage(3)).getAnnotations()) as { dest: unknown[] }[];
      if (!entry || !Array.isArray(entry.dest) || !link) throw new Error('Missing destination.');
      const page = await doc.getPage(2);
      expect(entry.dest).toEqual([page.ref, { name: 'XYZ' }, null, null, null]);
      expect(link.dest).toEqual([page.ref, { name: 'XYZ' }, 70, 220, null]);
      const box = screenBox(page.getViewport({ scale: 1 }), rect);
      expect(inkBounds(await picture(bytes, 72, 2))).toEqual(box);
    } finally {
      await task.destroy();
    }
  }
);

it.each(sheets)('removes only text outside the drawing – $name', async (spec) => {
  const view = await viewportOf(await sheetBytes(spec));
  const bytes = await sheetBytes(spec, (p) => {
    p.drawText('Dune', { x: 42, y: 320, size: 14 });
    p.drawText('Beyond', { x: Number(view.viewBox[2]) + 4, y: 320, size: 14 });
  });
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const count = await removeHiddenText(doc, {
    hiddenText: false,
    outsidePage: true,
    ocrText: false,
  });
  expect(count.outsidePage).toBe(1);
  const source = await picture(bytes);
  expect(inkBounds(source).right).toBeGreaterThan(0);
  expect(difference(source, await picture(await savePdf(doc)), 0).count).toBe(0);
});

it.each(sheets)('measures room for edits against the drawn edge – $name', async (spec) => {
  const view = await viewportOf(await sheetBytes(spec));
  const x = Number(view.viewBox[2]) - 52;
  const bytes = await sheetBytes(spec, (p) => p.drawText('Old', { x, y: 300, size: 14 }));
  const block = await inspectTextAt(await PDFDocument.load(bytes), {
    page: 1,
    at: { x: x + 5, y: 302 },
  });
  if (!block) throw new Error('No editable line.');
  const edited = await replaceText(bytes, { page: 1, block, text: 'New' });
  expect(difference(await picture(bytes), await picture(edited.bytes)).count).toBeGreaterThan(10);
  await expect(replaceText(bytes, { page: 1, block, text: 'Widespread' })).rejects.toThrow(
    /off the edge/
  );
});

it.each(sheets)('rotates from the angle displayed – $name', async (spec) => {
  const bytes = await sheetBytes(spec, (p) => p.drawRectangle(rect));
  const before = await picture(bytes);
  const { left, right, top, bottom } = inkBounds(before);
  const turned = await rotatePages(bytes, { pages: [1], degrees: 90 });
  expect(inkBounds(await picture(turned.bytes))).toEqual({
    left: before.heightPx - bottom,
    right: before.heightPx - top,
    top: left,
    bottom: right,
  });
});

async function inheritedPaper() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([550, 650]);
  const tree = doc.catalog.Pages();
  tree.set(PDFName.CropBox, doc.context.obj([140, 240, 440, 410]));
  tree.set(PDFName.Rotate, PDFNumber.of(90));
  page.node.delete(PDFName.Rotate);
  return doc.save();
}

it.each(['blank', 'slip'])(
  'a %s page stands alone under a cropped and turned parent',
  async (kind) => {
    const bytes = await inheritedPaper();
    const result =
      kind === 'blank'
        ? await insertBlankPages(bytes, { atPage: 1, count: 1 })
        : await insertSlipSheet(bytes, { atPage: 1, label: 'A' });
    const added = await picture(result.bytes);
    expect(added.frame).toMatchObject({ view: [0, 0, 170, 300], rotate: 0, userUnit: 1 });
    expect([added.widthPx, added.heightPx]).toEqual([170, 300]);
    if (kind === 'slip') expect(inkBounds(added).right).toBeLessThan(170);
  }
);

it('the destination tree cannot crop or rotate a page from another file', async () => {
  const sourceBytes = await sheetBytes({ name: 'insert', unit: 2 });
  const result = await insertPagesFrom(await inheritedPaper(), { atPage: 1, sourceBytes });
  const added = await picture(result.bytes);
  expect(added.frame).toMatchObject({ view: [0, 0, 320, 550], rotate: 0, userUnit: 2 });
  expect([added.widthPx, added.heightPx]).toEqual([640, 1100]);
});
