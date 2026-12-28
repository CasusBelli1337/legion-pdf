import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFRawStream } from 'pdf-lib';
import { loadInPlace } from './load-in-place';

async function pageWithText(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([612, 792]).drawText('EXHIBIT A');
  return document.save();
}

function streamsOf(document: PDFDocument): PDFRawStream[] {
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream);
}

describe('loadInPlace', () => {
  it('parses every stream as a view of the file, never a copy of it', async () => {
    const bytes = await pageWithText();
    const streams = streamsOf(await loadInPlace(bytes));
    expect(streams.length).toBeGreaterThan(0);
    for (const stream of streams) expect(stream.contents.buffer).toBe(bytes.buffer);
  });

  it('reads a file that sits inside a larger buffer from its own start', async () => {
    const bytes = await pageWithText();
    const roomy = new Uint8Array(bytes.byteLength + 100);
    roomy.set(bytes, 60);
    const document = await loadInPlace(roomy.subarray(60, 60 + bytes.byteLength));
    expect(document.getPageCount()).toBe(1);
  });

  it('leaves the file it was given untouched by a change and a save', async () => {
    const bytes = await pageWithText();
    const before = bytes.slice();
    const document = await loadInPlace(bytes);
    document.getPage(0).drawText('more');
    await document.save();
    expect(bytes).toEqual(before);
  });
});
