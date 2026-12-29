/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * The two ways a file makes several pages share what they draw: one list of drawing
 * instructions (or one stream) that several pages point at, and one reusable graphic
 * (a form XObject) that each page's own instructions place.
 */

import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import type { PDFRef } from 'pdf-lib';
import { extractTextItems } from './ocr/pdfjs-extract.testkit';

export type Sharing = 'list' | 'stream' | 'graphic';

export const SHARED_LINE = 'Violet Dune signed here';
const SHOW = `BT /F1 12 Tf 20 120 Td (${SHARED_LINE}) Tj ET`;

/** `pages` pages of 300 by 300 points that all show SHARED_LINE with its baseline at (20, 120). */
export async function sharingPdf(how: Sharing, pages = 3): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const { context } = document;
  const font = await document.embedFont(StandardFonts.Helvetica);
  const resources = { Font: { F1: font.ref } };
  const graphic = context.register(
    context.stream(SHOW, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 300, 300],
      Resources: resources,
    })
  );
  const stream = context.register(context.stream(SHOW));
  const list = context.register(context.obj([stream]));
  // One set of fonts and pictures, too: such writers share both.
  const names = context.register(
    context.obj(how === 'graphic' ? { XObject: { G0: graphic } } : resources)
  );
  for (let page = 0; page < pages; page += 1) {
    const { node } = document.addPage([300, 300]);
    const own = (): PDFRef => context.register(context.stream('q /G0 Do Q'));
    node.set(PDFName.Contents, how === 'graphic' ? own() : how === 'list' ? list : stream);
    node.set(PDFName.Resources, names);
  }
  return document.save();
}

/** What each page says, read by pdf.js. */
export async function linesByPage(bytes: Uint8Array, pages = 3): Promise<string[]> {
  const found: string[] = [];
  for (let page = 1; page <= pages; page += 1) {
    const items = await extractTextItems(bytes, page);
    found.push(
      items
        .map(({ str }) => str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    );
  }
  return found;
}
