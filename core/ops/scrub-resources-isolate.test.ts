/**
 * Red team round 3, R3-C1: a kept page the trimmer cannot read used to keep
 * the shared dictionary whole, so Delete, Extract, Split and Insert wrote the
 * removed page's picture and its form's text into the file without a word.
 * Such a page now keeps only what a name in its instructions mentions; one
 * whose instructions cannot even be decoded refuses the operation.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { deflateSync } from 'node:zlib';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fakePageRaster } from '../redact/raster.testkit';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { insertPagesFrom } from './insert';
import { finish, loadPdf, sealResult } from './pdf-io';
import { UnreadableKeptPageError } from './scrub-copied';
import { forensicHits } from './scrub-forensics.testkit';
import { MARKERS, PAGE_CONTENT, grayPicture, sharedResourcesPdf } from './scrub-resources.testkit';
import { splitByRanges } from './split';

/** A compressed inline picture and then an operator no reader knows: its end cannot be proved. */
function unprovablePicture(): Buffer {
  const head = Buffer.from('q 20 0 0 20 10 10 cm\nBI /W 4 /H 4 /CS /G /BPC 8 /F /Fl ID ', 'latin1');
  const data = deflateSync(Buffer.from([0x10, 0x80, 0xf0, 0x40, 0x10, 0x80, 0xf0, 0x40]));
  return Buffer.concat([head, data, Buffer.from('\nEI\nQ\nBX /Tag sillyop EX\n', 'latin1')]);
}

/**
 * R4-C2: the removed page's names written where they are not names – inside a
 * string, a comment and proved picture data (16 uncompressed gray samples).
 */
const NAMES_THAT_ARE_NOT = Buffer.from(
  '\nBT /F1 10 Tf 10 60 Td (the exhibit shows /ImGone Do and /FmGone Do) Tj ET\n' +
    '% /ImGone Do was here once\n' +
    'q 16 0 0 1 10 40 cm BI /W 16 /H 1 /CS /G /BPC 8 ID /ImGone Do      \nEI Q\n',
  'latin1'
);

/** The shared-dictionary fixture with page 1's instructions made unreadable (or undecodable). */
async function unreadablePageOne(
  how: 'unreadable' | 'undecodable' | 'names-in-data'
): Promise<Uint8Array> {
  const document = await PDFDocument.load(await sharedResourcesPdf());
  const { context } = document;
  const head = Buffer.from(PAGE_CONTENT.one + '\n', 'latin1');
  const decoys = how === 'names-in-data' ? NAMES_THAT_ARE_NOT : Buffer.alloc(0);
  const content =
    how === 'undecodable'
      ? context.stream('not really jbig2', { Filter: 'JBIG2Decode' })
      : context.stream(Buffer.concat([head, decoys, unprovablePicture()]));
  document.getPage(0).node.set(PDFName.Contents, context.register(content));
  return document.save();
}

async function redactPageTwo(bytes: Uint8Array): Promise<Uint8Array> {
  const outcome = await applyRedactions(
    bytes,
    {
      boxes: [{ id: 'm', page: 2, rect: { x: 0, y: 0, width: 200, height: 200 } }],
      dpi: 72,
      reOcr: false,
      verifyStrings: [],
    },
    {
      render: nodeRenderPort,
      rasterize: () =>
        Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 72 })),
    }
  );
  return outcome.result.bytes;
}

function expectPageTwoGone(bytes: Uint8Array): void {
  expect(forensicHits(bytes, MARKERS.gonePicture)).toBe(0);
  expect(forensicHits(bytes, MARKERS.goneFormText)).toBe(0);
  expect(forensicHits(bytes, MARKERS.keptPicture)).toBeGreaterThan(0);
}

describe('a kept page the trimmer cannot read', () => {
  it('Delete keeps nothing of page 2 and says page 1 could not be checked', async () => {
    const result = await deletePages(await unreadablePageOne('unreadable'), { pages: [2] });
    expectPageTwoGone(result.bytes);
    expect(result.detail.notes.join(' ')).toMatch(/^Could not check page 1 exactly\./);
  });

  // R4-C2: a name inside a string, a comment or picture data is not a name.
  it('does not keep the removed page’s pictures for names written in text, comments or picture data', async () => {
    const result = await deletePages(await unreadablePageOne('names-in-data'), { pages: [2] });
    expectPageTwoGone(result.bytes);
  });

  // R4-H2: the receipt says only what is proven.
  it('says the page may still hold the removed pages’ pictures, never that nothing went', async () => {
    const result = await deletePages(await unreadablePageOne('unreadable'), { pages: [2] });
    const note = result.detail.notes.join(' ');
    expect(note).toContain('may still hold pictures of the removed pages');
    expect(note).not.toContain('nothing of the removed pages');
  });

  it('Redaction beside such a page refuses and says how to go on', async () => {
    const source = await unreadablePageOne('unreadable');
    await expect(redactPageTwo(source)).rejects.toThrow(
      /NOT applied: page 1 could not be read exactly.*Redact page 1 too/
    );
  });

  it('Extract, Split and Insert keep nothing of page 2 either', async () => {
    const source = await unreadablePageOne('unreadable');
    expectPageTwoGone(
      (await extractPages(source, { pages: [1, 3], removeFromSource: false })).bytes
    );
    const split = await splitByRanges(source, ['1', '3']);
    for (const part of split.detail.parts) {
      expect(forensicHits(part, MARKERS.gonePicture)).toBe(0);
      expect(forensicHits(part, MARKERS.goneFormText)).toBe(0);
    }
    expect(split.detail.notes.join(' ')).toContain('Could not check page 1');
    const host = await PDFDocument.create();
    host.addPage([300, 300]);
    const inserted = await insertPagesFrom(await host.save(), {
      atPage: 2,
      sourceBytes: source,
      sourcePages: [1],
    });
    expectPageTwoGone(inserted.bytes);
    expect(inserted.detail.notes.join(' ')).toContain('Could not check page 1');
  });

  it('the kept page still finds every name it draws with', async () => {
    const result = await deletePages(await unreadablePageOne('unreadable'), { pages: [2] });
    const kept = await loadPdf(result.bytes);
    const resources = kept.getPage(0).node.Resources();
    const names = (category: string): string[] =>
      resources
        ?.lookupMaybe(PDFName.of(category), PDFDict)
        ?.keys()
        .map((key) => key.decodeText()) ?? [];
    expect(names('XObject').sort()).toEqual(['FmKeep', 'ImKeep']);
    expect(names('Font')).toEqual(['F1']);
  });

  it('refuses when a kept page cannot even be decoded, and offers Redact', async () => {
    const source = await unreadablePageOne('undecodable');
    await expect(deletePages(source, { pages: [2] })).rejects.toThrow(UnreadableKeptPageError);
    await expect(deletePages(source, { pages: [2] })).rejects.toThrow(/Redact page 1 first/);
    await expect(splitByRanges(source, ['1'])).rejects.toThrow(/Nothing was changed: page 1/);
  });

  it('does not refuse when nothing is left out', async () => {
    const source = await unreadablePageOne('undecodable');
    const all = await extractPages(source, { pages: [1, 2, 3], removeFromSource: false });
    expect(all.pagesOut).toBe(3);
    expect(all.detail.notes).toEqual([]);
  });
});

describe('the write guard', () => {
  async function pageWithUnusedPicture(): Promise<PDFDocument> {
    const document = await PDFDocument.create();
    const page = document.addPage([300, 300]);
    const unused = grayPicture(document.context, 'ZQXNEVERDRAWNASHFORD');
    page.node.set(PDFName.Resources, document.context.obj({ XObject: { Unused: unused } }));
    page.drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    return document;
  }

  it('refuses bytes in which a page holds a picture nothing on it draws', async () => {
    const bytes = await (await pageWithUnusedPicture()).save();
    await expect(sealResult(bytes, 1, 1, undefined)).rejects.toThrow(
      /page 1 holds pictures or fonts nothing on it uses/
    );
  });

  it('every ordinary write passes it: the save drops what a page never uses', async () => {
    const result = await finish(await pageWithUnusedPicture(), 1, 1, undefined);
    expect(forensicHits(result.bytes, 'ZQXNEVERDRAWNASHFORD')).toBe(0);
  });
});
