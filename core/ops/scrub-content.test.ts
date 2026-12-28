import { PDFDocument, PDFStream, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { decodedStream, pageContentStreams } from './scrub-content';

const latin1 = (bytes: Uint8Array | null | undefined): string =>
  bytes === null || bytes === undefined ? '' : Buffer.from(bytes).toString('latin1');

describe('decodedStream', () => {
  // A page drawn on before saving holds a stream whose stored bytes are already
  // compressed; reading those as operators found no words at all.
  it('reads a page drawn on in memory from its operators', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([300, 300]);
    page.drawText('Ashford', { x: 20, y: 200, size: 12, font });
    const text = pageContentStreams(page).map(latin1).join('\n');
    expect(text).toContain(`<${font.encodeText('Ashford').toString().slice(1, -1)}> Tj`);
  });

  it('decodes a compressed stream read from a file', async () => {
    const source = await PDFDocument.create();
    source.addPage([100, 100]).drawRectangle({ x: 1, y: 1, width: 5, height: 5 });
    const document = await PDFDocument.load(await source.save());
    expect(latin1(pageContentStreams(document.getPage(0))[0])).toMatch(/0 0 0 rg/);
  });

  it('says null for a filter it cannot undo, never empty bytes', async () => {
    const document = await PDFDocument.create();
    const { context } = document;
    const ref = context.register(context.stream('not really jbig2', { Filter: 'JBIG2Decode' }));
    const saved = await PDFDocument.load(await document.save());
    expect(decodedStream(saved.context.lookup(ref, PDFStream))).toBeNull();
  });
});
