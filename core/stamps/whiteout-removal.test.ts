/**
 * What Cover and retype's wording promises, proved on the saved file: the words
 * under the box leave the FILE (not just the view), replacement text that quoted
 * them goes too and the receipt hears about it, and a scanned picture under the
 * box is only covered.
 */

import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { fileHolds, makeTaggedPdf, taggedLine } from '../edit/tagged-testkit';
import { inkedPng } from '../ocr/png-fixture.testkit';
import { applyWhiteout } from './whiteout';

const SECRET = 'The deposit is forfeited to Corvane Holdings.';
const KEPT = 'An untouched closing line stays.';
const OVER_SECRET = { x: 40, y: 275, width: 340, height: 18 };

async function taggedPage(): Promise<Uint8Array> {
  const content = [
    taggedLine(`/Span <</ActualText (${SECRET}) /MCID 0>>`, SECRET, 280),
    taggedLine('/P <</MCID 1>>', KEPT, 200),
  ].join('\n');
  return makeTaggedPdf({
    pages: [{ content }],
    tree: [
      { id: 'secret', type: 'P', actualText: SECRET, kids: [0] },
      { id: 'kept', type: 'P', kids: [1] },
    ],
  });
}

async function scannedPage(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const picture = await document.embedPng(inkedPng(300, 300));
  document.addPage([400, 400]).drawImage(picture, { x: 50, y: 50, width: 300, height: 300 });
  return document.save();
}

function imageBytes(document: PDFDocument): number {
  let total = 0;
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    const subtype = object instanceof PDFRawStream ? object.dict.get(PDFName.of('Subtype')) : null;
    if (subtype === PDFName.of('Image') && object instanceof PDFRawStream) {
      total += object.contents.length;
    }
  }
  return total;
}

describe('Cover and retype removes the covered words from the file', () => {
  it('leaves no readable copy of them anywhere, replacement text included', async () => {
    const source = await taggedPage();
    expect(fileHolds(source, 'Corvane')).toBe(true);

    const result = await applyWhiteout(source, {
      page: 1,
      rect: OVER_SECRET,
      removeCoveredText: true,
    });

    expect(fileHolds(result.bytes, 'Corvane')).toBe(false);
    expect(fileHolds(result.bytes, 'forfeited')).toBe(false);
    expect(fileHolds(result.bytes, KEPT)).toBe(true);
    expect(result.detail.glyphsRemoved).toBe(SECRET.length);
  });

  it("hands the edit engine's note about that replacement text to the receipt", async () => {
    const result = await applyWhiteout(await taggedPage(), {
      page: 1,
      rect: OVER_SECRET,
      removeCoveredText: true,
    });

    expect(result.detail.notes.join(' ')).toMatch(/still said the old words\. It was removed/);
  });

  it('only paints over a scanned picture: the picture is still in the file', async () => {
    const source = await scannedPage();
    const before = imageBytes(await PDFDocument.load(source));
    expect(before).toBeGreaterThan(0);
    const result = await applyWhiteout(source, {
      page: 1,
      rect: { x: 100, y: 150, width: 200, height: 100 },
      removeCoveredText: true,
    });

    expect(result.detail).toEqual({ glyphsRemoved: 0, notes: [] });
    expect(imageBytes(await PDFDocument.load(result.bytes))).toBe(before);
  });
});
