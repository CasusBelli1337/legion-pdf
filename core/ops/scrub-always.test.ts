/**
 * Red team round 3, R3-H1: five places Remove hidden information passed over
 * silently, whatever was ticked. Each now goes on every run and is counted in
 * the receipt: a reusable graphic and a pattern listed but never drawn, a
 * picture's alternate version, and `%` comments in a page's drawing
 * instructions and in a Type 3 glyph nothing draws.
 */

import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { scrubMetadata } from './scrub';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';
import { addPage, flated, form, helvetica, type3Font } from './scrub-content-comments.testkit';

const NEVER_DRAWN = 'ZQXNEVERDRAWNASHFORD';
const PATTERN_TEXT = 'ZQXPATTERNCELLASHFORD';
const ALTERNATE = 'ZQXALTERNATEASHFORD';
const PAGE_COMMENT = 'ZQXPAGECOMMENTASHFORD';
const GLYPH_COMMENT = 'ZQXGLYPHCOMMENTASHFORD';
const VISIBLE = 'Ashford v. Perrin Vale';

async function hiddenFive(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await helvetica(document);
  const { context } = document;
  const fontOnly = { Font: { F1: font } };
  const alternate = context.register(
    context.stream(ALTERNATE, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: ALTERNATE.length,
      Height: 1,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
  const shown = context.register(
    context.stream('\x20\x90\xc0\xff', {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 2,
      Height: 2,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
      Alternates: [{ Image: alternate, DefaultForPrinting: false }],
    })
  );
  const pattern = flated(context, `BT /F1 10 Tf 0 5 Td (${PATTERN_TEXT}) Tj ET`, {
    Type: 'Pattern',
    PatternType: 1,
    PaintType: 1,
    TilingType: 1,
    BBox: [0, 0, 400, 20],
    XStep: 400,
    YStep: 20,
    Resources: fontOnly,
  });
  const content = flated(
    context,
    `% ${PAGE_COMMENT} note to self\nBT /F1 12 Tf 20 250 Td (${VISIBLE}) Tj ET\n` +
      'q 40 0 0 40 20 150 cm /Shown Do Q\nBT /T3 20 Tf 20 100 Td (aa) Tj ET'
  );
  addPage(document, content, (ctx) => ({
    Font: { F1: font, T3: type3Font(ctx) },
    XObject: {
      Shown: shown,
      Never: form(ctx, `BT /F1 10 Tf 0 5 Td (${NEVER_DRAWN}) Tj ET`, ctx.obj(fontOnly)),
    },
    Pattern: { Hid: pattern },
  }));
  return document.save({ useObjectStreams: false });
}

describe('removed on every run, whatever is ticked', () => {
  it('takes the five out of the bytes, says so, and leaves the page drawn', async () => {
    const source = await hiddenFive();
    const markers = [NEVER_DRAWN, ALTERNATE, PAGE_COMMENT];
    for (const marker of markers) expect(forensicHits(source, marker), marker).toBeGreaterThan(0);

    const result = await scrubMetadata(source, {
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: false,
      removeComments: false,
      remove: [],
    });

    for (const marker of [...markers, PATTERN_TEXT, GLYPH_COMMENT, 'ZQX-SECRET']) {
      expect(forensicHits(result.bytes, marker), marker).toBe(0);
    }
    expect(forensicHits(result.bytes, 'Ashford v. Perrin Vale')).toBeGreaterThan(0);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
    const cleared = result.detail.clearedFields.join('\n');
    expect(cleared).toContain('Pictures, fonts and graphics listed but never drawn');
    expect(cleared).toContain('Alternate versions of pictures (1)');
    expect(cleared).toMatch(/Notes hidden in the drawing instructions \(\d+\)/);
    const kept = await PDFDocument.load(result.bytes);
    const xobjects = kept.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'));
    expect(String(xobjects)).toContain('/Shown');
  });
});
