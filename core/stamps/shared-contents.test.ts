/**
 * Some programs give several pages one and the same list of drawing instructions.
 * pdf-lib adds to that list in place, so what was stamped on one page was drawn on
 * every page that shares it: with Bates numbers, each page showed them all, and
 * the report said each had its own.
 */

import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { expect, it } from 'vitest';
import { extractTextItems } from '../ocr/pdfjs-extract.testkit';
import { applyBates } from './bates';
import { applyExhibitStamp } from './exhibit';

async function sharedContents(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const { context } = document;
  const font = await document.embedFont(StandardFonts.Courier);
  const contents = context.register(context.stream('BT /F1 12 Tf 20 120 Td (Original) Tj ET'));
  const shared = context.register(context.obj([contents]));
  for (let page = 0; page < 3; page += 1) {
    const { node } = document.addPage([300, 300]);
    node.set(PDFName.Contents, shared);
    node.set(PDFName.Resources, context.obj({ Font: { F1: font.ref } }));
  }
  return document.save();
}

async function wordsOn(bytes: Uint8Array): Promise<string[][]> {
  const pages = await Promise.all([1, 2, 3].map((page) => extractTextItems(bytes, page)));
  return pages.map((items) => items.map(({ str }) => str).filter((str) => str !== ''));
}

const PLACE = { fontSize: 10, margin: 12, position: 'bottom-right' } as const;

it('gives each page only its own Bates number', async () => {
  const { bytes, detail } = await applyBates(await sharedContents(), {
    ...PLACE,
    prefix: 'FILE-',
    startNumber: 1,
    padWidth: 4,
    pages: [1, 2],
    whiteBackingBox: true,
  });
  expect(detail.batesApplied).toEqual(['FILE-0001', 'FILE-0002']);
  expect(await wordsOn(bytes)).toEqual([
    ['Original', 'FILE-0001'],
    ['Original', 'FILE-0002'],
    ['Original'],
  ]);
});

it('stamps an exhibit label on the page it was asked for, and no other', async () => {
  const options = { ...PLACE, label: 'A-7', pages: [1], bordered: true };
  const { bytes } = await applyExhibitStamp(await sharedContents(), options);
  expect(await wordsOn(bytes)).toEqual([['Original', 'A-7'], ['Original'], ['Original']]);
});
