/**
 * Which pages the viewer must not draw. The ceiling is lowered to 64 KB for
 * this file only, so every hostile part here is a few hundred packed bytes
 * that inflate past it; nothing large is ever built.
 */

import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import type { PDFObject, PDFPage, PDFRef } from 'pdf-lib';
import type * as SizeLimits from '@shared/size-limits';
import { pagesTooLargeToDraw } from './page-unpack';

const LIMIT = 64 * 1024;

vi.mock('@shared/size-limits', async (importOriginal) => ({
  ...(await importOriginal<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 64 * 1024,
}));

const DRAWING = '0 0 m 72 72 l S\n';

/** A stream that inflates to `unpackedBytes`, with `entries` in its dictionary. */
function packed(
  document: PDFDocument,
  unpackedBytes: number,
  entries: Record<string, PDFObject | string | number | number[]> = {}
): PDFRef {
  const body = Buffer.concat([
    Buffer.from(DRAWING, 'latin1'),
    Buffer.alloc(Math.max(0, unpackedBytes - DRAWING.length), 0x20),
  ]);
  const dict = document.context.obj({ Filter: 'FlateDecode', ...entries });
  return document.context.register(PDFRawStream.of(dict, deflateSync(body)));
}

function drawsFrom(page: PDFPage, content: PDFRef): void {
  page.node.set(PDFName.Contents, content);
}

function withForm(document: PDFDocument, page: PDFPage, form: PDFRef): void {
  page.node.set(PDFName.Resources, document.context.obj({ XObject: { X1: form } }));
}

function form(document: PDFDocument, unpackedBytes: number): PDFRef {
  return packed(document, unpackedBytes, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] });
}

async function pagesOf(count: number): Promise<{ document: PDFDocument; pages: PDFPage[] }> {
  const document = await PDFDocument.create();
  const pages = Array.from({ length: count }, () => document.addPage([612, 792]));
  for (const page of pages) drawsFrom(page, packed(document, 200));
  return { document, pages };
}

/** Saved and read back, as the doc store would see the file. */
async function surveyed(document: PDFDocument): Promise<number[]> {
  const reloaded = await PDFDocument.load(await document.save({ useObjectStreams: false }));
  return pagesTooLargeToDraw(reloaded);
}

describe('pagesTooLargeToDraw', () => {
  it('names nothing on an ordinary document', async () => {
    const { document } = await pagesOf(3);
    expect(await surveyed(document)).toEqual([]);
  });

  it('names the page whose own content unpacks past the ceiling, and only that page', async () => {
    const { document, pages } = await pagesOf(3);
    drawsFrom(pages[1] as PDFPage, packed(document, LIMIT * 4));
    expect(await surveyed(document)).toEqual([2]);
  });

  it('lets a part just under the ceiling through', async () => {
    const { document, pages } = await pagesOf(2);
    drawsFrom(pages[0] as PDFPage, packed(document, LIMIT - 1024));
    expect(await surveyed(document)).toEqual([]);
  });

  it('finds the part inside a form the page draws, nested a level down', async () => {
    const { document, pages } = await pagesOf(3);
    const inner = form(document, LIMIT * 4);
    const outer = packed(document, 200, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] });
    const outerStream = document.context.lookup(outer) as PDFRawStream;
    outerStream.dict.set(PDFName.Resources, document.context.obj({ XObject: { X2: inner } }));
    withForm(document, pages[2] as PDFPage, outer);
    expect(await surveyed(document)).toEqual([3]);
  });

  it('does not blame a page that only LINKS to the page that is too large', async () => {
    const { document, pages } = await pagesOf(2);
    const [first, second] = pages as [PDFPage, PDFPage];
    drawsFrom(second, packed(document, LIMIT * 4));
    const link = document.context.register(
      document.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 0, 9, 9],
        P: first.ref,
        Dest: [second.ref, 'Fit'],
      })
    );
    first.node.set(PDFName.Annots, document.context.obj([link]));
    expect(await surveyed(document)).toEqual([2]);
  });

  it('names every page that inherits resources holding the part', async () => {
    const { document, pages } = await pagesOf(3);
    for (const page of pages) page.node.delete(PDFName.Resources);
    const tree = document.catalog.Pages();
    tree.set(
      PDFName.Resources,
      document.context.obj({ XObject: { X1: form(document, LIMIT * 4) } })
    );
    expect(await surveyed(document)).toEqual([1, 2, 3]);
  });

  it('reads a filter by its short name, as pdf.js would undo it', async () => {
    const { document, pages } = await pagesOf(2);
    drawsFrom(pages[0] as PDFPage, packed(document, LIMIT * 4, { Filter: 'Fl' }));
    expect(await surveyed(document)).toEqual([1]);
  });

  it('measures a picture by the size it says it is, which is what pdf.js reads', async () => {
    const { document, pages } = await pagesOf(2);
    const picture = (width: number, unpacked: number): PDFRef =>
      packed(document, unpacked, {
        Type: 'XObject',
        Subtype: 'Image',
        Width: width,
        Height: width,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
      });
    // 200 x 200 RGB is 120,000 bytes; the stream itself is tiny.
    withForm(document, pages[0] as PDFPage, picture(200, 100));
    // 10 x 10 says 300 bytes: pdf.js reads that much, however far the data would inflate.
    withForm(document, pages[1] as PDFPage, picture(10, LIMIT * 4));
    expect(await surveyed(document)).toEqual([1]);
  });

  it('ignores an attached file, which no page draws', async () => {
    const { document } = await pagesOf(1);
    packed(document, LIMIT * 4, { Type: 'EmbeddedFile' });
    expect(await surveyed(document)).toEqual([]);
  });
});
