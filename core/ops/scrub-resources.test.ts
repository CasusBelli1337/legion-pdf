import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFStream, StandardFonts } from 'pdf-lib';
import type { PDFContext, PDFRef } from 'pdf-lib';
import { inkedPng } from '../ocr/png-fixture.testkit';
import { createPdf, loadPdf, savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import { settleStowawayPages, tagSourcePages } from './scrub-pages';
import { pagesWithUnusedResources, trimPageResources } from './scrub-resources';
import {
  MARKERS,
  addRawPage,
  drawnOperators,
  formXObject,
  grayPicture,
  missingNames,
  onePagePdf,
  sharedResourcesPdf,
} from './scrub-resources.testkit';

/** Keys of one category in a page's own resource dictionary. */
function keysOf(document: PDFDocument, page: number, category: string): string[] {
  const resources = document.getPage(page - 1).node.Resources();
  const held = document.context.lookup(resources?.get(PDFName.of(category)));
  return held instanceof PDFDict
    ? held
        .keys()
        .map((key) => key.decodeText())
        .sort()
    : [];
}

function holderResources(context: PDFContext, ref: PDFRef | undefined): PDFDict {
  const holder = context.lookup(ref);
  if (!(holder instanceof PDFStream)) throw new Error('test: expected a stream');
  return context.lookup(holder.dict.get(PDFName.Resources)) as PDFDict;
}

/**
 * Pages 1 and 3 copied into a new document the way Delete and Extract copy
 * them (rebuild.ts), but without the trim, so each test decides when it runs.
 */
async function keptPagesOneAndThree(inherited = false): Promise<PDFDocument> {
  const source = await loadPdf(await sharedResourcesPdf(inherited));
  const rebuilt = await createPdf();
  tagSourcePages(source);
  for (const page of await rebuilt.copyPages(source, [0, 2])) rebuilt.addPage(page);
  settleStowawayPages(rebuilt);
  return rebuilt;
}

describe('trimPageResources – pages that shared one dictionary', () => {
  // savePdf trims too now (the write guard needs it), so the controls write raw.
  it('the fixture leaks without trimming (control)', async () => {
    const bytes = await (await keptPagesOneAndThree()).save();
    expect(forensicHits(bytes, MARKERS.gonePicture)).toBeGreaterThan(0);
    expect(forensicHits(bytes, MARKERS.goneFormText)).toBeGreaterThan(0);
  });

  it("removes the deleted page's picture and its form's text from the copy", async () => {
    const rebuilt = await keptPagesOneAndThree();
    const result = trimPageResources(rebuilt);
    const bytes = await savePdf(rebuilt);
    expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
    expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
    expect(forensicHits(bytes, MARKERS.keptPicture)).toBeGreaterThan(0);
    // Page 1 drops 3, page 3 drops 5, the kept form 7 and the pattern 8 (both shared the dict).
    expect(result).toEqual({
      pagesTrimmed: 2,
      entriesDropped: 23,
      unparsedPages: [],
      isolatedPages: [],
    });
  });

  it('kept pages still resolve every name and draw exactly the same operators', async () => {
    const untrimmed = await savePdf(await keptPagesOneAndThree());
    const rebuilt = await keptPagesOneAndThree();
    trimPageResources(rebuilt);
    const trimmed = await savePdf(rebuilt);
    const reopened = await loadPdf(trimmed);
    expect(missingNames(reopened)).toEqual([]);
    expect(pagesWithUnusedResources(reopened)).toEqual([]);
    expect(keysOf(reopened, 1, 'XObject')).toEqual(['FmKeep', 'ImKeep']);
    expect(keysOf(reopened, 2, 'XObject')).toEqual(['ImKeep']);
    expect(keysOf(reopened, 2, 'ColorSpace')).toEqual(['CS1']);
    expect(keysOf(reopened, 1, 'ColorSpace')).toEqual([]);
    const drawn = await drawnOperators(trimmed);
    expect(drawn).toEqual(await drawnOperators(untrimmed));
    expect(drawn[0]).toEqual(
      expect.arrayContaining(['paintImageXObject', 'paintFormXObjectBegin'])
    );
    expect(drawn[0]).toEqual(expect.arrayContaining(['setFont', 'showText', 'setGState']));
    expect(drawn[1]).toEqual(expect.arrayContaining(['paintImageXObject', 'showText']));
  });

  it('gives a form and a pattern that pointed at the shared dictionary their own trimmed one', async () => {
    const rebuilt = await keptPagesOneAndThree();
    trimPageResources(rebuilt);
    const { context } = rebuilt;
    const xobjects = context.lookup(rebuilt.getPage(0).node.Resources()?.get(PDFName.XObject));
    const form = holderResources(
      context,
      (xobjects as PDFDict).get(PDFName.of('FmKeep')) as PDFRef
    );
    expect(form.keys().map((key) => key.decodeText())).toEqual(['ProcSet', 'Font']);
    const patterns = context.lookup(
      rebuilt.getPage(0).node.Resources()?.get(PDFName.of('Pattern'))
    );
    const pattern = holderResources(context, (patterns as PDFDict).get(PDFName.of('P1')) as PDFRef);
    expect(pattern.keys().map((key) => key.decodeText())).toEqual(['ProcSet']);
  });

  it('lists the pages holding unused entries before trimming and none after', async () => {
    const rebuilt = await keptPagesOneAndThree();
    expect(pagesWithUnusedResources(rebuilt)).toEqual([1, 2]);
    trimPageResources(rebuilt);
    expect(pagesWithUnusedResources(rebuilt)).toEqual([]);
    expect(trimPageResources(rebuilt).entriesDropped).toBe(0);
  });
});

describe('trimPageResources – resources inherited from the page tree', () => {
  it('gives each page its own dictionary and takes the shared one off the page tree', async () => {
    const document = await loadPdf(await sharedResourcesPdf(true));
    expect(document.getPage(0).node.get(PDFName.Resources)).toBeUndefined();
    document.removePage(1);
    const result = trimPageResources(document);
    expect(result.unparsedPages).toEqual([]);
    expect(document.catalog.Pages().get(PDFName.Resources)).toBeUndefined();
    expect(document.getPage(0).node.get(PDFName.Resources)).toBeInstanceOf(PDFDict);
    const bytes = await savePdf(document);
    expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
    expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
    expect(forensicHits(bytes, MARKERS.keptPicture)).toBeGreaterThan(0);
    expect(missingNames(await loadPdf(bytes))).toEqual([]);
  });

  it('the inherited fixture leaks without trimming (control)', async () => {
    const document = await loadPdf(await sharedResourcesPdf(true));
    document.removePage(1);
    expect(forensicHits(await document.save(), MARKERS.gonePicture)).toBeGreaterThan(0);
  });

  it('copies made from inherited pages are trimmed the same way', async () => {
    const rebuilt = await keptPagesOneAndThree(true);
    trimPageResources(rebuilt);
    const bytes = await savePdf(rebuilt);
    expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
    expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
  });
});

/** XObjects: one the page draws (`ImKeep`) and one it never names (`ImGone`, the marker). */
function pictures(context: PDFContext): Record<string, unknown> {
  return {
    ImKeep: grayPicture(context, MARKERS.keptPicture),
    ImGone: grayPicture(context, MARKERS.gonePicture),
  };
}

describe('trimPageResources – inline images', () => {
  it('steps over picture data that holds "(" and keeps every colour space', async () => {
    const content = 'BI /W 4 /H 1 /CS /CS0 /BPC 8 ID ((((\nEI\nq 14 0 0 1 0 0 cm /ImKeep Do Q';
    const document = await loadPdf(
      await onePagePdf(content, (context) => ({
        XObject: pictures(context),
        ColorSpace: { CS0: 'DeviceGray', CS9: 'DeviceRGB' },
      }))
    );
    expect(trimPageResources(document)).toEqual({
      pagesTrimmed: 1,
      entriesDropped: 1,
      unparsedPages: [],
      isolatedPages: [],
    });
    expect(keysOf(document, 1, 'ColorSpace')).toEqual(['CS0', 'CS9']);
    expect(keysOf(document, 1, 'XObject')).toEqual(['ImKeep']);
    expect(forensicHits(await savePdf(document), MARKERS.gonePicture)).toBe(0);
  });

  it('steps over compressed picture data when drawing instructions follow its end', async () => {
    const data = deflateSync(Buffer.from('((((  EI  ((((', 'latin1'));
    const head = Buffer.from('BI /W 14 /H 1 /CS /G /BPC 8 /F /Fl ID ', 'latin1');
    const tail = Buffer.from('\nEI\nq 14 0 0 1 0 0 cm /ImKeep Do Q\n', 'latin1');
    const document = await loadPdf(
      await onePagePdf(Buffer.concat([head, data, tail]), (context) => ({
        XObject: pictures(context),
      }))
    );
    expect(trimPageResources(document).unparsedPages).toEqual([]);
    expect(keysOf(document, 1, 'XObject')).toEqual(['ImKeep']);
  });

  // R3-C1: left whole, the page kept a removed page's picture. It now keeps
  // every entry a name in its instructions mentions, and nothing else.
  it('keeps what a name mentions when the end of its picture cannot be proved', async () => {
    // Declared 3 samples wide, but 4 bytes come before EI.
    const content = 'BI /W 3 /H 1 /CS /G /BPC 8 ID ((((\nEI\nq /ImKeep Do Q';
    const document = await loadPdf(
      await onePagePdf(content, (context) => ({ XObject: pictures(context) }))
    );
    expect(trimPageResources(document)).toEqual({
      pagesTrimmed: 0,
      entriesDropped: 0,
      unparsedPages: [],
      isolatedPages: [1],
    });
    expect(keysOf(document, 1, 'XObject')).toEqual(['ImKeep']);
  });
});

describe('trimPageResources – what it must never drop', () => {
  it('lists a page whose content cannot be decoded and leaves it untouched', async () => {
    const document = await loadPdf(await sharedResourcesPdf());
    const { context } = document;
    const opaque = context.register(context.stream('not really jbig2', { Filter: 'JBIG2Decode' }));
    document.getPage(1).node.set(PDFName.Contents, opaque);
    const shared = document.getPage(1).node.get(PDFName.Resources);
    const result = trimPageResources(document);
    expect(result.unparsedPages).toEqual([2]);
    expect(result.pagesTrimmed).toBe(2);
    expect(document.getPage(1).node.get(PDFName.Resources)).toBe(shared);
    expect(pagesWithUnusedResources(document)).toEqual([]);
  });

  it('reads names written with #xx escapes, upper- or lower-case', async () => {
    const content = 'q /Im#4Beep Do Q q /Im#2dk Do Q';
    const document = await loadPdf(
      await onePagePdf(content, (context) => ({
        XObject: {
          ...pictures(context),
          'Im-k': grayPicture(context, 'ZQXDASHPICTURE'),
          Unused: grayPicture(context, 'ZQXUNUSEDPICTURE'),
        },
      }))
    );
    trimPageResources(document);
    expect(keysOf(document, 1, 'XObject')).toEqual(['Im-k', 'ImKeep']);
  });

  it('matches a key pdf-lib read with a lower-case escape left in it', async () => {
    // pdf-lib decodes only upper-case #xx when it parses a key, so the file's
    // /Im#4Bb#2dk is held as "ImKb#2dk"; the content's name must match that.
    const written = await onePagePdf('q /Im#4Bb#2dk Do Q', (context) => ({
      XObject: { ImQQQQQQQk: grayPicture(context, MARKERS.keptPicture), ...pictures(context) },
    }));
    const raw = Buffer.from(written).toString('latin1').replace('/ImQQQQQQQk', '/Im#4Bb#2dk');
    const document = await loadPdf(Buffer.from(raw, 'latin1'));
    trimPageResources(document);
    expect(keysOf(document, 1, 'XObject')).toEqual(['ImKb#2dk']);
  });

  it('keeps the default colour spaces a viewer consults without any name', async () => {
    const document = await loadPdf(
      await onePagePdf('0 0 1 rg 0 0 5 5 re f', () => ({
        ColorSpace: { DefaultRGB: ['CalRGB', { WhitePoint: [0.95, 1, 1.09] }], CS2: 'DeviceRGB' },
      }))
    );
    trimPageResources(document);
    expect(keysOf(document, 1, 'ColorSpace')).toEqual(['DefaultRGB']);
  });

  it("keeps what a Type 3 font's glyphs draw when the font borrows the page's resources", async () => {
    const document = await PDFDocument.create({ updateMetadata: false });
    const { context } = document;
    const glyph = context.register(context.stream('0 0 d0 q /ImGlyph Do Q'));
    const type3 = context.register(
      context.obj({
        Type: 'Font',
        Subtype: 'Type3',
        FontBBox: [0, 0, 1, 1],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        CharProcs: { a: glyph },
        Encoding: { Type: 'Encoding', Differences: [97, 'a'] },
        FirstChar: 97,
        LastChar: 97,
        Widths: [1000],
      })
    );
    const resources = context.obj({
      Font: { T3: type3 },
      XObject: { ImGlyph: grayPicture(context, 'ZQXGLYPH'), ...pictures(context) },
    });
    addRawPage(document, 'BT /T3 12 Tf (a) Tj ET', context.register(resources));
    const reopened = await loadPdf(await document.save({ useObjectStreams: false }));
    trimPageResources(reopened);
    expect(keysOf(reopened, 1, 'XObject')).toEqual(['ImGlyph']);
  });

  it('keeps what a form without resources of its own draws with', async () => {
    const document = await PDFDocument.create({ updateMetadata: false });
    const { context } = document;
    const borrowing = formXObject(context, 'q /ImKeep Do Q');
    const resources = context.obj({ XObject: { Fm: borrowing, ...pictures(context) } });
    addRawPage(document, '/Fm Do', context.register(resources));
    const reopened = await loadPdf(await document.save({ useObjectStreams: false }));
    trimPageResources(reopened);
    expect(keysOf(reopened, 1, 'XObject')).toEqual(['Fm', 'ImKeep']);
  });

  it('reads a page drawn on in memory from its operators, not its compressed bytes', async () => {
    const document = await PDFDocument.create({ updateMetadata: false });
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([300, 300]);
    page.drawText('Ashford', { x: 10, y: 10, size: 12, font });
    const xobjects = page.node.Resources()?.lookup(PDFName.XObject);
    (xobjects as PDFDict).set(PDFName.of('Stray'), grayPicture(document.context, 'ZQXSTRAY'));
    const fontKeys = keysOf(document, 1, 'Font');
    const result = trimPageResources(document);
    expect(result.unparsedPages).toEqual([]);
    expect(keysOf(document, 1, 'Font')).toEqual(fontKeys);
    expect(fontKeys).toHaveLength(1);
    expect(forensicHits(await savePdf(document), 'ZQXSTRAY')).toBe(0);
  });

  it('keeps the picture of a page built from a raster before it is saved (redaction)', async () => {
    const document = await PDFDocument.create({ updateMetadata: false });
    const page = document.addPage([300, 300]);
    page.drawImage(await document.embedPng(inkedPng(30, 30)), {
      x: 0,
      y: 0,
      width: 300,
      height: 300,
    });
    const pictureKeys = keysOf(document, 1, 'XObject');
    expect(trimPageResources(document)).toMatchObject({ pagesTrimmed: 1, unparsedPages: [] });
    expect(keysOf(document, 1, 'XObject')).toEqual(pictureKeys);
    const drawn = await drawnOperators(await savePdf(document));
    expect(drawn[0]).toContain('paintImageXObject');
  });
});
