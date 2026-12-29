/**
 * A crop box that is empty or off its sheet is no reason to refuse ordinary work:
 * each operation takes the page as the viewer shows it, the whole sheet. Only
 * redaction refuses such a page (`page-shapes.test.ts`).
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { applyBates, applyExhibitStamp, applyPageNumbers, applyWatermark } from '../stamps';
import { insertSlipSheet } from '../stamps/slip-sheet';
import { addComment } from '../comments/add-comment';
import { inspectTextAt, replaceText } from '../edit';
import { writeTextLayer } from '../ocr/text-layer';
import { insertBlankPages, insertPagesFrom } from './insert';
import { rotatePages } from './rotate';

const CROPS = { empty: [0, 0, 0, 0], 'off the sheet': [700, 800, 900, 1000] };

async function sheet(crop: number[] | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('The record', { x: 72, y: 700, size: 12, font });
  if (crop) page.node.set(PDFName.CropBox, doc.context.obj(crop));
  return doc.save();
}

const OPERATIONS: Record<string, (bytes: Uint8Array) => Promise<{ bytes: Uint8Array }>> = {
  'Bates numbers': (bytes) =>
    applyBates(bytes, {
      fontSize: 12,
      margin: 36,
      whiteBackingBox: true,
      pages: [1],
      prefix: 'VD',
      padWidth: 4,
      startNumber: 1,
      position: 'bottom-right',
    }),
  'page numbers': (bytes) =>
    applyPageNumbers(bytes, {
      template: 'Page {n} of {total}',
      pages: [1],
      placement: 'footer',
      alignment: 'center',
      fontSize: 10,
      margin: 36,
      startNumber: 1,
    }),
  'an exhibit stamp': (bytes) =>
    applyExhibitStamp(bytes, {
      label: 'EXHIBIT A',
      pages: [1],
      position: 'bottom-right',
      fontSize: 14,
      margin: 36,
      bordered: true,
    }),
  'a watermark': (bytes) =>
    applyWatermark(bytes, {
      text: 'DRAFT',
      pages: [1],
      orientation: 'diagonal',
      opacity: 0.3,
      fontSize: 72,
      color: '#808080',
    }),
  'a slip sheet': (bytes) => insertSlipSheet(bytes, { label: 'Exhibit A', atPage: 1 }),
  'a blank page': (bytes) => insertBlankPages(bytes, { atPage: 1, count: 1 }),
  'pages from the file': (bytes) => insertPagesFrom(bytes, { atPage: 1, sourceBytes: bytes }),
  'a turn': (bytes) => rotatePages(bytes, { pages: [1], degrees: 90 }),
  'a comment': (bytes) =>
    addComment(
      bytes,
      {
        page: 1,
        at: { x: 300, y: 300 },
        text: 'See this',
        author: 'V. Dune',
      },
      new Date(0)
    ),
  'recognized text': (bytes) =>
    writeTextLayer(bytes, [
      {
        page: 1,
        widthPx: 612,
        heightPx: 792,
        words: [{ text: 'Dune', confidence: 99, box: { x0: 10, y0: 10, x1: 60, y1: 24 } }],
        blank: false,
      },
    ]),
  'a text edit': async (bytes) => {
    const block = await inspectTextAt(await PDFDocument.load(bytes), {
      page: 1,
      at: { x: 80, y: 703 },
    });
    if (block === null) throw new Error('No text there.');
    return replaceText(bytes, { page: 1, block, text: 'The file' });
  },
};

/** Every page's sheet, turn, drawing instructions and annotation boxes. */
async function drawn(bytes: Uint8Array): Promise<unknown> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray() : [contents];
    const text = parts.map((part) => {
      if (part === undefined) return ''; // A blank page.
      const stream = doc.context.lookup(part);
      if (!(stream instanceof PDFRawStream)) throw new Error('No drawing instructions.');
      return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    });
    const notes = page.node.Annots()?.asArray() ?? [];
    return {
      sheet: page.getMediaBox(),
      turn: page.getRotation().angle,
      // Fonts and pictures are named at random.
      text: text.join('\n').replace(/\/[A-Za-z]+-\d+/g, '/Name'),
      notes: notes.map((note) =>
        doc.context.lookup(note, PDFDict).get(PDFName.of('Rect'))?.toString()
      ),
    };
  });
}

describe.each(Object.entries(CROPS))('a page whose crop box is %s', (_name, crop) => {
  it.each(Object.entries(OPERATIONS))('takes %s as an uncropped page does', async (_op, run) => {
    const [odd, plain] = await Promise.all([run(await sheet(crop)), run(await sheet(null))]);
    expect(await drawn(odd.bytes)).toEqual(await drawn(plain.bytes));
  });
});
