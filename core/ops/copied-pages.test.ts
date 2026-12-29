/**
 * Red team round 2, R2-C1 and R2-C2, through the operations an attorney runs.
 * A removed page must not ride along with a kept one:
 *   - C1: LibreOffice and FPDF give every page ONE shared /Resources, so a kept
 *     page used to carry the removed page's pictures, forms and fonts;
 *   - C2: a kept page's widget or reply points (via /Parent, /Kids, /IRT,
 *     /Popup) at the removed page's field or note, which came along with it.
 * scrub-resources.test.ts and scrub-annots*.test.ts test the parts; these
 * hold Delete, Extract, Split and Redact to the result.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fakePageRaster } from '../redact/raster.testkit';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';
import { SECOND_BOX, SHARED_VALUE, SSN_VALUE, NAME_VALUE } from './scrub-annots-forms.testkit';
import { plantNestedFields, plantSharedField } from './scrub-annots-forms.testkit';
import { NOTE_POPUP, NOTE_TEXT, REPLY_TEXT, plantReplyAcross } from './scrub-annots-notes.testkit';
import { threePages } from './scrub-annots-rebuild.testkit';
import { MARKERS, sharedResourcesPdf } from './scrub-resources.testkit';
import { splitByRanges } from './split';

function expectPageTwoGone(bytes: Uint8Array): void {
  expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
  expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
  expect(forensicHits(bytes, MARKERS.keptPicture)).toBeGreaterThan(0);
}

async function redactPageTwo(bytes: Uint8Array): Promise<Uint8Array> {
  const outcome = await applyRedactions(
    bytes,
    {
      boxes: [{ id: 'm', page: 2, rect: { x: 0, y: 0, width: 200, height: 200 } }],
      dpi: 48,
      reOcr: false,
      verifyStrings: [],
    },
    {
      render: nodeRenderPort,
      rasterize: () =>
        Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 48 })),
    }
  );
  return outcome.result.bytes;
}

describe('R2-C1: pages that shared one resource dictionary', () => {
  for (const inherited of [false, true]) {
    const how = inherited ? 'inherited from the page tree' : 'shared by reference';
    it(`Delete leaves nothing of the deleted page (${how})`, async () => {
      const source = await sharedResourcesPdf(inherited);
      expect(forensicHits(source, MARKERS.gonePicture)).toBeGreaterThan(0);
      const { bytes } = await deletePages(source, { pages: [2] });
      expectPageTwoGone(bytes);
      expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
    });

    it(`Extract and Split copy only what their pages draw (${how})`, async () => {
      const source = await sharedResourcesPdf(inherited);
      const extracted = await extractPages(source, { pages: [1, 3], removeFromSource: false });
      expectPageTwoGone(extracted.bytes);
      const split = await splitByRanges(source, ['1', '3']);
      for (const part of split.detail.parts) {
        expect(forensicHits(part, MARKERS.gonePicture)).toBe(0);
        expect(forensicHits(part, MARKERS.goneFormText)).toBe(0);
      }
    });
  }

  it('Redact rebuilds page 2 as a picture and the kept pages lose its originals', async () => {
    const output = await redactPageTwo(await sharedResourcesPdf());
    expectPageTwoGone(output);
  });

  // LibreOffice-style: a stamp on kept page 1 whose appearance draws with the
  // page's shared dictionary kept page 2's picture reachable through it.
  it("a kept page's stamp drawing with the shared dictionary does not keep page 2's picture", async () => {
    const document = await PDFDocument.load(await sharedResourcesPdf());
    const { context } = document;
    const page = document.getPage(0).node;
    const appearance = context.register(
      context.stream('BT /F1 9 Tf 2 2 Td (Approved) Tj ET', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 60, 14],
        Resources: page.get(PDFName.Resources),
      })
    );
    const stamp = context.obj({
      Type: 'Annot',
      Subtype: 'Stamp',
      Rect: [20, 20, 80, 34],
      AP: { N: appearance },
    });
    page.set(PDFName.of('Annots'), context.obj([context.register(stamp)]));
    const { bytes } = await deletePages(await document.save(), { pages: [2] });
    expectPageTwoGone(bytes);
    const kept = await PDFDocument.load(bytes);
    const fonts = kept.context
      .lookup(
        kept
          .getPage(0)
          .node.Annots()
          ?.lookup(0, PDFDict)
          .lookup(PDFName.of('AP'), PDFDict)
          .get(PDFName.of('N')),
        PDFStream
      )
      .dict.lookup(PDFName.Resources, PDFDict)
      .lookup(PDFName.of('Font'), PDFDict);
    expect(fonts.has(PDFName.of('F1'))).toBe(true);
  });

  it('Redact refuses when a kept page cannot be read, instead of keeping the shared pictures', async () => {
    const document = await PDFDocument.load(await sharedResourcesPdf());
    const { context } = document;
    const opaque = context.register(context.stream('not really jbig2', { Filter: 'JBIG2Decode' }));
    document.getPage(0).node.set(PDFName.Contents, opaque);
    const bytes = await document.save();
    await expect(redactPageTwo(bytes)).rejects.toThrow(/redaction was NOT applied: page 1/);
  });
});

describe('R2-C2: form answers and notes of a removed page', () => {
  it("Delete drops the removed page's box of a shared field and keeps the answer the kept page shows", async () => {
    const { bytes } = await deletePages(await threePages(plantSharedField), { pages: [2] });
    expect(forensicHits(bytes, SECOND_BOX)).toBe(0);
    expect(forensicHits(bytes, SHARED_VALUE)).toBeGreaterThan(0);
  });

  it('Delete drops a sibling field whose only box was on the removed page', async () => {
    const { bytes } = await deletePages(await threePages(plantNestedFields), { pages: [1] });
    expect(forensicHits(bytes, SSN_VALUE)).toBe(0);
    expect(forensicHits(bytes, NAME_VALUE)).toBeGreaterThan(0);
  });

  it('Delete drops a note that a reply on a kept page answered, with its pop-up', async () => {
    const { bytes } = await deletePages(await threePages(plantReplyAcross), { pages: [2] });
    expect(forensicHits(bytes, NOTE_TEXT)).toBe(0);
    expect(forensicHits(bytes, NOTE_POPUP)).toBe(0);
    expect(forensicHits(bytes, REPLY_TEXT)).toBeGreaterThan(0);
    expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
  });
});
