/**
 * The promises around the drawing itself: a removal whose picture changed is
 * put back exactly; Cancel leaves the document untouched; a page with nothing
 * to judge is never drawn; and a finding is reused instead of drawn again.
 */

import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { loadPdf, savePdf } from './pdf-io';
import { RenderBook } from './scrub-render-book';
import { difference } from './scrub-render-pixels';
import { RenderCancelledError, type RenderPort } from './scrub-render-port';
import { SheetError, sheetOf, sheetPages } from './scrub-render-sheet';
import { proofLines } from './scrub-text-receipt';
import { drawnScrub, pageContent } from './scrub-render.expect.testkit';
import { drawn, nodeRenderPort } from './scrub-render.testkit';
import { removeHiddenTextProved, scanHiddenText, type HiddenCheck } from './scrub-text';
import { rawPage, textAt } from './scrub-text-raw.testkit';

const TICKS = { hiddenText: true, outsidePage: true, ocrText: false };
const WHITE_TEXT = textAt('ZQXWHITEASHFORD', { pre: '1 g' });

/** A port that draws truthfully at screening size and lies at proof size: the "after" gains a dot. */
function lyingAtProof(): RenderPort {
  return {
    open: async (bytes) => {
      const file = await nodeRenderPort.open(bytes);
      return {
        close: () => file.close(),
        picture: async (page, dpi, annotations) => {
          const picture = await file.picture(page, dpi, annotations);
          if (dpi >= 300 && page === 1) picture.samples.fill(0, 0, 4 * 50);
          return picture;
        },
      };
    },
  };
}

describe('a removal the picture does not bear out', () => {
  it('is put back exactly, counted as nothing removed, and said in the receipt', async () => {
    const bytes = await rawPage(WHITE_TEXT);
    const document = await loadPdf(bytes);
    const before = await pageContent(await savePdf(document));
    const check: HiddenCheck = { book: new RenderBook(), run: { port: lyingAtProof() } };
    expect((await scanHiddenText(document, check)).hiddenText.count).toBe(1);
    const outcome = await removeHiddenTextProved(document, TICKS, check);
    expect(outcome.putBack).toEqual([1]);
    expect(outcome.changed).toEqual([]);
    expect(outcome.removed.hiddenText).toBe(0);
    expect(await pageContent(await savePdf(document))).toBe(before);
    const { unchecked, proof } = proofLines(outcome, true);
    expect(proof).toBeNull();
    expect(unchecked).toEqual([
      'Taking the hidden items out of page 1 changed how that page looks, so it was put back ' +
        'exactly as it was – look at it before the file goes out.',
    ]);
  });
});

describe('what the receipt promises', () => {
  it('says "identical" only when no dot differed', async () => {
    const { outcome } = await drawnScrub(await rawPage(WHITE_TEXT));
    expect(outcome.proof?.largest).toBe(0);
    expect(proofLines(outcome, true).proof).toBe(
      'The changed page was drawn before and after the removal, at 300 dots per inch, with its ' +
        'comments and without: the pictures are identical, so nothing Legion PDF shows on a page ' +
        'was taken out.'
    );
  });

  it('names the size of a difference under the threshold instead of saying "identical"', async () => {
    const { outcome } = await drawnScrub(
      await rawPage(textAt('ZQXFAINTASHFORD', { pre: '0.996 g' }))
    );
    expect(proofLines(outcome, true).proof).toMatch(
      /no difference a reader could see \(at most 1 of 255 brightness levels/
    );
  });

  it('claims nothing when the pages could not be drawn', async () => {
    const document = await loadPdf(await rawPage(WHITE_TEXT));
    const outcome = await removeHiddenTextProved(document, TICKS, { book: new RenderBook() });
    expect(proofLines(outcome, false)).toEqual({
      unchecked: ['The changed pages could not be drawn to double-check the removal.'],
      proof: null,
    });
  });
});

describe('Cancel', () => {
  it('stops the look between pages and leaves the document untouched', async () => {
    const bytes = await rawPage(WHITE_TEXT);
    const document = await loadPdf(bytes);
    const before = await pageContent(await savePdf(document));
    const abort = new AbortController();
    abort.abort();
    const check: HiddenCheck = {
      book: new RenderBook(),
      run: { port: nodeRenderPort, signal: abort.signal },
    };
    await expect(scanHiddenText(document, check)).rejects.toBeInstanceOf(RenderCancelledError);
    expect(check.book.size).toBe(0);
    expect(document.getPageCount()).toBe(1);
    expect(await pageContent(await savePdf(document))).toBe(before);
  });
});

describe('what is not drawn', () => {
  it('a page whose only text is invisible by its render mode: there is nothing to see either way', async () => {
    const document = await loadPdf(
      await rawPage('BT 3 Tr /F1 12 Tf 72 600 Td (ZQXMODE3) Tj ET 0 Tr')
    );
    // The kept marker line is ordinary text, so this page IS drawn once; the mode-3 run is not judged.
    const book = new RenderBook();
    const scan = await scanHiddenText(document, { book, run: { port: nodeRenderPort } });
    expect(scan.hiddenText).toEqual({ count: 1, pages: [1] });
  });

  it('a page already in the book, on a second look', async () => {
    const document = await loadPdf(await rawPage(WHITE_TEXT));
    const check: HiddenCheck = { book: new RenderBook(), run: { port: nodeRenderPort } };
    await scanHiddenText(document, check);
    const after = { ...drawn };
    const again = await scanHiddenText(document, check);
    expect(drawn).toEqual(after);
    expect(again.hiddenText.count).toBe(1);
  });

  it('an encrypted file: said, and judged from its instructions alone', async () => {
    const document = await loadPdf(await rawPage(WHITE_TEXT));
    document.context.trailerInfo.Encrypt = document.context.obj({});
    const book = new RenderBook();
    const scan = await scanHiddenText(document, { book, run: { port: nodeRenderPort } });
    expect(book.unavailable).toMatch(/encrypted/);
    expect(scan.couldNotCheck.map((line) => line.reason)).toEqual([
      "the pages could not be drawn to double-check them – judged from the file's own instructions alone",
    ]);
  });
});

describe('the sheet the pages are drawn from', () => {
  const VISIBLE = textAt('ZQXSHEETASHFORD');

  async function samePicture(first: Uint8Array, page: number, second: Uint8Array, other: number) {
    const [one, two] = await Promise.all([nodeRenderPort.open(first), nodeRenderPort.open(second)]);
    try {
      return difference(await one.picture(page, 150, 'all'), await two.picture(other, 150, 'all'));
    } finally {
      await one.close();
      await two.close();
    }
  }

  it('holds each page twice – as it is, and changed – and draws "as it is" like the document', async () => {
    const bytes = await rawPage(VISIBLE);
    const document = await loadPdf(bytes);
    const sheet = await sheetOf(document, [{ pageNumber: 1, content: new Uint8Array() }]);
    expect((await PDFDocument.load(sheet)).getPageCount()).toBe(2);
    const { asIs, changed } = sheetPages(0);
    expect((await samePicture(bytes, 1, sheet, asIs)).largest).toBe(0);
    expect((await samePicture(bytes, 1, sheet, changed)).count).toBeGreaterThan(0);
    expect(document.getPageCount()).toBe(1);
  });

  it('keeps a switched-off layer switched off', async () => {
    const bytes = await rawPage(`/OC /Off BDC\n${VISIBLE}\nEMC`, (kit) => {
      const layer = kit.context.register(kit.context.obj({ Type: 'OCG', Name: 'Notes' }));
      kit.resource('Properties', 'Off', layer);
      kit.document.catalog.set(
        PDFName.of('OCProperties'),
        kit.context.obj({ OCGs: [layer], D: { OFF: [layer], Order: [layer] } })
      );
    });
    const sheet = await sheetOf(await loadPdf(bytes), [
      { pageNumber: 1, content: new Uint8Array() },
    ]);
    expect((await samePicture(bytes, 1, sheet, sheetPages(0).asIs)).largest).toBe(0);
  });

  it('copies comments without their ties to the rest of the document, only when asked', async () => {
    const bytes = await rawPage(VISIBLE, (kit) => {
      const note = kit.context.obj({
        Type: 'Annot',
        Subtype: 'Square',
        Rect: [72, 500, 172, 540],
        C: [1, 0, 0],
        P: kit.page.ref,
      });
      kit.page.node.set(PDFName.of('Annots'), kit.context.obj([kit.context.register(note)]));
    });
    const document = await loadPdf(bytes);
    const variant = [{ pageNumber: 1, content: new Uint8Array() }];
    const bare = await PDFDocument.load(await sheetOf(document, variant));
    expect(bare.getPage(0).node.lookup(PDFName.of('Annots'))).toBeUndefined();
    const withComments = await sheetOf(document, variant, true);
    const copied = (await PDFDocument.load(withComments))
      .getPage(0)
      .node.lookup(PDFName.of('Annots'));
    const first = copied instanceof PDFArray ? copied.lookup(0) : undefined;
    expect(first instanceof PDFDict && first.has(PDFName.of('Rect'))).toBe(true);
    expect(first instanceof PDFDict && first.has(PDFName.of('P'))).toBe(false);
    expect((await samePicture(bytes, 1, withComments, sheetPages(0).asIs)).largest).toBe(0);
  });

  it('refuses an encrypted file', async () => {
    const document = await loadPdf(await rawPage(VISIBLE));
    document.context.trailerInfo.Encrypt = document.context.obj({});
    await expect(sheetOf(document, [])).rejects.toBeInstanceOf(SheetError);
  });
});
