/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * Two fictional pages built to be redacted hard: marks at the start, middle
 * and end of a line, a whole line, two on one line, inside a shaded table
 * cell, a term broken across two lines, large and small type, half a word, and
 * a hand-drawn box over a picture. The second page is 28-line pleading paper.
 *
 * Every word is drawn at a position this file works out itself, so a test can
 * say which words must be gone, which must come back, and where each one sits.
 */

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import type { PdfRect } from '@shared/types';

/** The padding the renderer gives a mark made from a search hit (src/features/redact/mark-geometry.ts). */
const MARK_PADDING_PT = 2;
const DESCENT = 0.25;

export interface PlacedWord {
  page: number;
  text: string;
  rect: PdfRect;
}

export interface TenMarks {
  bytes: Uint8Array;
  /** One per marked rectangle; `text` is what a search would have found there. */
  marks: { page: number; rect: PdfRect; text?: string }[];
  /** What must not be readable anywhere afterwards. */
  goneTerms: string[];
  /** Every word no mark touches: what the searchable copy should still say. */
  kept: PlacedWord[];
}

interface Pen {
  page: PDFPage;
  pageNumber: number;
  font: PDFFont;
  size: number;
}

/** Text between ‹ and › is marked; the rest is kept. */
const SEGMENT = /‹([^›]*)›|([^‹]+)/g;

/** Letter by letter: pdf-lib measures with kerning but draws without it. */
function widthOf(font: PDFFont, text: string, size: number): number {
  return [...text].reduce((total, letter) => total + font.widthOfTextAtSize(letter, size), 0);
}

class Builder {
  readonly marks: TenMarks['marks'] = [];
  readonly kept: PlacedWord[] = [];

  /** One line of text, its marked parts turned into padded marks. */
  line(pen: Pen, x: number, y: number, source: string): void {
    let cursor = x;
    for (const [, marked, plain] of source.matchAll(SEGMENT)) {
      const text = marked ?? plain ?? '';
      const width = widthOf(pen.font, text, pen.size);
      pen.page.drawText(text, { x: cursor, y, size: pen.size, font: pen.font });
      const rect = { x: cursor, y: y - pen.size * DESCENT, width, height: pen.size };
      if (marked === undefined) this.keep(pen, cursor, rect, text, source);
      else this.marks.push({ page: pen.pageNumber, rect: padded(rect), text });
      cursor += width;
    }
  }

  private keep(pen: Pen, x: number, line: PdfRect, text: string, source: string): void {
    for (const match of text.matchAll(/\S+/g)) {
      // The rest of a half-marked word is neither gone nor whole: it is not scored.
      if (match.index === 0 && source.includes(`›${match[0]}`)) continue;
      const before = widthOf(pen.font, text.slice(0, match.index), pen.size);
      const width = widthOf(pen.font, match[0], pen.size);
      this.kept.push({
        page: pen.pageNumber,
        text: match[0],
        rect: { ...line, x: x + before, width },
      });
    }
  }
}

function padded(rect: PdfRect): PdfRect {
  return {
    x: rect.x - MARK_PADDING_PT,
    y: rect.y - MARK_PADDING_PT,
    width: rect.width + 2 * MARK_PADDING_PT,
    height: rect.height + 2 * MARK_PADDING_PT,
  };
}

const PROSE = [
  '‹HERONGATE› was the code word for the north gate that spring.',
  'The foreman gave ‹Tamsin Verrall› the second key before the harvest began.',
  'Every invoice for the pump repairs was sent to ‹Bramblewick›',
  '‹The Kestrel ledger was hidden under the workshop stairs.›',
  'She paid ‹QUILLON-4471› first and then ‹OSPREY-9983› the following week.',
  'The orchard was later sold at a public auction to ‹Marigold›',
  '‹Quarry› Partners, which has owned the land since that date.',
  'The label on the crate read ‹COPPER›FIELD in faded blue paint.',
];

const TABLE = [
  ['Date', 'Paid to', 'Amount'],
  ['April 4', '‹Lanternhouse›', '$1,250.00'],
  ['May 9', 'Orchard supply', '$310.45'],
  ['June 2', 'County clerk', '$435.00'],
] as const;
const COLUMNS = [80, 220, 400] as const;
const ROW = 24;

function drawTable(builder: Builder, pen: Pen, top: number): void {
  TABLE.forEach((cells, row) => {
    const y = top - row * ROW;
    pen.page.drawRectangle({
      x: 72,
      y: y - 8,
      width: 440,
      height: ROW,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.75,
      // Shaded, so a bar in it must be read as shading and not as paper.
      ...(row === 1 ? { color: rgb(0.86, 0.86, 0.9) } : {}),
    });
    cells.forEach((cell, column) => builder.line(pen, COLUMNS[column] ?? 72, y, cell));
  });
}

/** Single-spaced type: the bars reach into the tails and tops of the lines beside them. */
const DENSE = [
  'Many of the young yearling plants, by any fair reading, were kept in the fourth yard and',
  'left there by ‹Peregrine Holt› until early July, when they were quietly put on a truck by',
  'a driver who gave the name ‹Ysolde Fairbank› and who had plainly been paid for the job.',
  'Nobody has yet explained why the key to the glasshouse was hanging by the front door, or',
  'why ‹Peregrine Holt› told the police that the glasshouse had always been kept open.',
];

function drawExhibitPage(builder: Builder, page: PDFPage, roman: PDFFont, sans: PDFFont): void {
  const pen = (font: PDFFont, size: number): Pen => ({ page, pageNumber: 1, font, size });
  builder.line(pen(sans, 26), 72, 720, 'Notice to ‹Vantrease› Growers');
  PROSE.forEach((text, index) => builder.line(pen(roman, 12), 72, 676 - index * 20, text));
  drawTable(builder, pen(roman, 11), 490);
  builder.line(
    pen(sans, 7),
    72,
    385,
    'Small print: the deposit was held by ‹Wrenfield Escrow› until the sale closed in the autumn.'
  );
  // A picture region: a photograph's worth of tone with a name written across it.
  page.drawRectangle({ x: 72, y: 220, width: 200, height: 130, color: rgb(0.72, 0.76, 0.7) });
  page.drawEllipse({ x: 215, y: 300, xScale: 35, yScale: 28, color: rgb(0.45, 0.5, 0.42) });
  page.drawText('PLUMSTONE', { x: 90, y: 250, size: 18, font: sans, color: rgb(0.1, 0.1, 0.1) });
  // Hand drawn: larger than the word, and it names no text.
  builder.marks.push({ page: 1, rect: { x: 84, y: 238, width: 130, height: 36 } });
  builder.line(pen(roman, 12), 300, 300, 'Photograph taken in the yard.');
  builder.line(pen(roman, 12), 300, 280, 'The crate is on the left.');
  DENSE.forEach((text, index) => builder.line(pen(roman, 11), 72, 180 - index * 12.5, text));
}

const PLEADING = [
  'Plaintiff ‹Odalys Brennock› alleges as follows:',
  '1. Plaintiff is a resident of the County of Monterey and has',
  'worked at the orchard since 2011.',
  '2. Defendant hired ‹Corwin Thackeray› to keep the gate records.',
  '3. On May 4 the sum of ‹$88,412.07› was moved to an account at',
  '‹Cinder Gully Bank› without notice to any partner.',
  '4. The transfer was approved by a manager who had left the',
  'company three weeks before the date on the form.',
  '5. No partner was told of the transfer until the audit.',
  '6. The auditor wrote to ‹Philippa Dunmore› on June 12.',
  '7. Her reply said that the ledger had been moved for safe',
  'keeping and would be returned by the end of the month.',
];

function drawPleadingPage(builder: Builder, page: PDFPage, roman: PDFFont): void {
  const pen: Pen = { page, pageNumber: 2, font: roman, size: 12 };
  for (const x of [100, 103, 560]) {
    page.drawLine({ start: { x, y: 0 }, end: { x, y: 792 }, thickness: 0.6 });
  }
  for (let number = 1; number <= 28; number += 1) {
    const y = 730 - (number - 1) * 24;
    builder.line(pen, 92 - widthOf(roman, String(number), 12), y, String(number));
    const text = PLEADING[number - 1];
    if (text !== undefined) builder.line(pen, 112, y, text);
  }
  builder.line({ ...pen, size: 10 }, 270, 40, 'COMPLAINT FOR DAMAGES');
}

/** The two pages, the marks on them, and what must and must not survive. */
export async function tenMarks(): Promise<TenMarks> {
  const document = await PDFDocument.create();
  const roman = await document.embedFont(StandardFonts.TimesRoman);
  const sans = await document.embedFont(StandardFonts.HelveticaBold);
  const builder = new Builder();
  drawExhibitPage(builder, document.addPage([612, 792]), roman, sans);
  drawPleadingPage(builder, document.addPage([612, 792]), roman);
  const { marks, kept } = builder;
  const goneTerms = [
    ...marks.flatMap(({ text }) => (text === undefined ? [] : [text])),
    'PLUMSTONE',
  ];
  return { bytes: await document.save(), marks, goneTerms, kept };
}
