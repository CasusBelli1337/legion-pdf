/**
 * Which pages the viewer must not draw, for the pictures that hide their size:
 * pictures written into a page's drawing instructions (BI … ID … EI), and
 * JPEG, JPEG 2000 and JBIG2 pictures whose own header claims more than the
 * PDF's /Width and /Height. The ceiling is 64 KB for this file only, so every
 * hostile picture is a few dozen bytes that SAY they are larger.
 */

import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import type { PDFPage, PDFRef } from 'pdf-lib';
import type * as SizeLimits from '@shared/size-limits';
import { codestream, genericRegion, jbig2, jpeg, pageInformation } from './codec-headers.testkit';
import { pagesTooLargeToDraw } from './page-unpack';

vi.mock('@shared/size-limits', async (importOriginal) => ({
  ...(await importOriginal<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 64 * 1024,
}));

/** Whatever pdf-lib's `obj` takes as a dictionary. */
type Entries = Parameters<PDFDocument['context']['obj']>[0] & Record<string, unknown>;

/** A packed stream of `bytes` with `entries` in its dictionary. */
function stream(document: PDFDocument, bytes: Uint8Array | string, entries: Entries = {}): PDFRef {
  const data = typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : bytes;
  const dict = document.context.obj({ Filter: 'FlateDecode', ...entries });
  return document.context.register(PDFRawStream.of(dict, deflateSync(data)));
}

function inline(dictionary: string): string {
  return `q 9 0 0 9 0 0 cm BI ${dictionary} ID \x00\x01\x02\nEI Q\n`;
}

const LARGE_INLINE = inline('/W 1000 /H 1000 /CS /G /BPC 8');
const SMALL_INLINE = inline('/W 10 /H 10 /CS /G /BPC 8');

async function pagesOf(count: number): Promise<{ document: PDFDocument; pages: PDFPage[] }> {
  const document = await PDFDocument.create();
  const pages = Array.from({ length: count }, () => document.addPage([612, 792]));
  for (const page of pages) page.node.set(PDFName.Contents, stream(document, '0 0 m 9 9 l S\n'));
  return { document, pages };
}

function drawsPicture(document: PDFDocument, page: PDFPage, picture: PDFRef): void {
  page.node.set(PDFName.Resources, document.context.obj({ XObject: { Im1: picture } }));
}

/** An image XObject declared 10 x 10 RGB over `data`, filtered as `filter` says. */
function picture(document: PDFDocument, data: Uint8Array, entries: Entries): PDFRef {
  const declared = { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10 };
  const dict = document.context.obj({ ...declared, ColorSpace: 'DeviceRGB', ...entries });
  return document.context.register(PDFRawStream.of(dict, data));
}

/** Saved and read back, as the doc store would see the file. */
async function surveyed(document: PDFDocument): Promise<number[]> {
  const reloaded = await PDFDocument.load(await document.save({ useObjectStreams: false }));
  return pagesTooLargeToDraw(reloaded);
}

describe('pagesTooLargeToDraw: pictures written into drawing instructions', () => {
  it('names the page whose own instructions carry the picture, and lets a small one through', async () => {
    const { document, pages } = await pagesOf(3);
    pages[1]?.node.set(PDFName.Contents, stream(document, LARGE_INLINE));
    pages[2]?.node.set(PDFName.Contents, stream(document, SMALL_INLINE));
    expect(await surveyed(document)).toEqual([2]);
  });

  it('finds it in one part of a page whose instructions come in several', async () => {
    const { document, pages } = await pagesOf(2);
    const parts = [stream(document, 'q\n'), stream(document, LARGE_INLINE)];
    pages[0]?.node.set(PDFName.Contents, document.context.obj(parts));
    expect(await surveyed(document)).toEqual([1]);
  });

  it('finds it inside a form the page draws', async () => {
    const { document, pages } = await pagesOf(2);
    const form = stream(document, LARGE_INLINE, { Subtype: 'Form', BBox: [0, 0, 9, 9] });
    drawsPicture(document, pages[1] as PDFPage, form);
    expect(await surveyed(document)).toEqual([2]);
  });

  it('finds it in an annotation appearance that does not call itself a form', async () => {
    const { document, pages } = await pagesOf(2);
    const look = stream(document, LARGE_INLINE, { BBox: [0, 0, 9, 9] });
    const note = { Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, 9, 9], AP: { N: look } };
    pages[0]?.node.set(PDFName.Annots, document.context.obj([document.context.obj(note)]));
    expect(await surveyed(document)).toEqual([1]);
  });

  it('finds it in a Type 3 glyph the page writes with', async () => {
    const { document, pages } = await pagesOf(2);
    const glyph = stream(document, `0 0 d0 ${LARGE_INLINE}`);
    const font = document.context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 9, 9],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: { a: glyph },
      Encoding: { Type: 'Encoding', Differences: [97, 'a'] },
      FirstChar: 97,
      LastChar: 97,
      Widths: [1000],
    });
    pages[1]?.node.set(PDFName.Resources, document.context.obj({ Font: { T3: font } }));
    expect(await surveyed(document)).toEqual([2]);
  });

  it('does not read a picture into an attached file that merely holds the letters', async () => {
    const { document } = await pagesOf(1);
    stream(document, LARGE_INLINE, { Type: 'EmbeddedFile' });
    expect(await surveyed(document)).toEqual([]);
  });
});

describe('pagesTooLargeToDraw: a picture whose own header claims more than it declares', () => {
  it('holds a JPEG to its frame header', async () => {
    const { document, pages } = await pagesOf(2);
    drawsPicture(
      document,
      pages[0] as PDFPage,
      picture(document, jpeg({ width: 400, height: 400 }), { Filter: 'DCTDecode' })
    );
    drawsPicture(
      document,
      pages[1] as PDFPage,
      picture(document, jpeg({ width: 10, height: 10 }), { Filter: 'DCTDecode' })
    );
    expect(await surveyed(document)).toEqual([1]);
  });

  it('reads the header under a filter put in front of the JPEG', async () => {
    const { document, pages } = await pagesOf(1);
    const packed = deflateSync(jpeg({ width: 400, height: 400 }));
    drawsPicture(
      document,
      pages[0] as PDFPage,
      picture(document, packed, { Filter: ['FlateDecode', 'DCTDecode'] })
    );
    expect(await surveyed(document)).toEqual([1]);
  });

  it('holds a JPEG 2000 picture to its size marker', async () => {
    const { document, pages } = await pagesOf(2);
    drawsPicture(
      document,
      pages[1] as PDFPage,
      picture(document, codestream({ width: 400, height: 400 }), { Filter: 'JPXDecode' })
    );
    expect(await surveyed(document)).toEqual([2]);
  });

  it('holds a JBIG2 picture to its page and regions, the shared ones included', async () => {
    const { document, pages } = await pagesOf(3);
    const mask = { ImageMask: true, Filter: 'JBIG2Decode' };
    const lying = jbig2([pageInformation(1_000, 1_000)]);
    drawsPicture(document, pages[0] as PDFPage, picture(document, lying, mask));
    const globals = stream(document, jbig2([genericRegion(1_000, 1_000)]));
    const small = jbig2([pageInformation(10, 10)]);
    const shared = { ...mask, DecodeParms: { JBIG2Globals: globals } };
    drawsPicture(document, pages[1] as PDFPage, picture(document, small, shared));
    drawsPicture(document, pages[2] as PDFPage, picture(document, small, mask));
    expect(await surveyed(document)).toEqual([1, 2]);
  });
});
