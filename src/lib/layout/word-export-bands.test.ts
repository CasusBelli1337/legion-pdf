/**
 * Red team round 4 (R4-H3): the Word export lost a visible line the text
 * export kept. It sat above the running head on one page only (the red team
 * put it outside the TrimBox, which hides nothing); a Word section has one
 * header, built from the first page, so one-page header text was in no header
 * and no body. It now goes into that page's body.
 */

import JSZip from 'jszip';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildDocx } from '@core/export';
import { layoutsOf } from './node-pipeline.testkit';

const ONE_PAGE_LINE = 'ZQXONEPAGEHEADLINEASHFORD';

async function fourPagesWithAHead(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = (await document.embedFont(StandardFonts.Helvetica)).ref;
  const { context } = document;
  for (let number = 1; number <= 4; number += 1) {
    const page = document.addPage([612, 792]);
    const extra = number === 2 ? `BT /F1 12 Tf 72 760 Td (${ONE_PAGE_LINE}) Tj ET\n` : '';
    const content =
      `BT /F1 9 Tf 72 740 Td (Ashford v. Perrin Vale, page ${number}) Tj ET\n` +
      extra +
      `BT /F1 12 Tf 72 400 Td (Body text of page ${number}) Tj ET`;
    page.node.set(PDFName.Contents, context.register(context.stream(content)));
    page.node.set(PDFName.Resources, context.obj({ Font: { F1: font } }));
    if (number === 2) page.node.set(PDFName.of('TrimBox'), context.obj([50, 50, 562, 742]));
  }
  return document.save();
}

async function partsHolding(bytes: Uint8Array, word: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const found: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if ((await zip.file(name)?.async('string'))?.includes(word) === true) found.push(name);
  }
  return found;
}

describe('header and footer text in the Word export', () => {
  it('keeps a line only one page carries above its running head', async () => {
    const layouts = await layoutsOf(await fourPagesWithAHead());
    const build = await buildDocx(layouts, { title: 'Ashford', scanPictures: 'omit' });
    expect(await partsHolding(build.bytes, ONE_PAGE_LINE)).toEqual(['word/document.xml']);
  });

  it('still makes the repeated running head the Word header', async () => {
    const layouts = await layoutsOf(await fourPagesWithAHead());
    const build = await buildDocx(layouts, { title: 'Ashford', scanPictures: 'omit' });
    expect(await partsHolding(build.bytes, 'Ashford v. Perrin Vale, page 1')).toEqual([
      'word/header1.xml',
    ]);
  });
});
