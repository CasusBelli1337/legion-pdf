/**
 * Remove hidden information on pages that share their drawing instructions. What is
 * outside one page's visible part can be in plain view on another: it goes from the
 * first and stays on the second.
 */

import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { linesByPage, SHARED_LINE, sharingPdf, type Sharing } from '../shared-contents.testkit';
import { RenderBook } from './scrub-render-book';
import type { RenderPort } from './scrub-render-port';
import { removeHiddenTextProved } from './scrub-text-clean';

const OUTSIDE = { hiddenText: false, outsidePage: true, ocrText: false };

const drawsNothing: RenderPort = {
  open: async () => ({
    picture: () => Promise.reject(new Error('This page could not be drawn.')),
    close: async () => undefined,
  }),
};

/** Page 1 is cropped to its upper part, so its line is outside; pages 2 and 3 show it. */
async function croppedFirst(how: Sharing): Promise<PDFDocument> {
  const document = await PDFDocument.load(await sharingPdf(how));
  document.getPage(0).setCropBox(0, 200, 300, 100);
  return document;
}

/** What the pages hold, with page 1's whole sheet in view again: pdf.js leaves out what is cropped. */
async function everyLine(document: PDFDocument): Promise<string[]> {
  document.getPage(0).setCropBox(0, 0, 300, 300);
  return linesByPage(await document.save());
}

describe('text outside one of the pages that share it', () => {
  it.each<Sharing>(['list', 'stream'])('goes from that page only (one %s)', async (how) => {
    const document = await croppedFirst(how);
    const outcome = await removeHiddenTextProved(document, OUTSIDE);
    expect(outcome.changed).toEqual([1]);
    expect(await everyLine(document)).toEqual(['', SHARED_LINE, SHARED_LINE]);
  });

  it('is put back exactly when the page cannot be drawn to prove it', async () => {
    const document = await croppedFirst('list');
    const outcome = await removeHiddenTextProved(document, OUTSIDE, {
      book: new RenderBook(),
      run: { port: drawsNothing },
    });
    expect(outcome.putBack).toEqual([1]);
    expect(await everyLine(document)).toEqual([SHARED_LINE, SHARED_LINE, SHARED_LINE]);
  });
});
