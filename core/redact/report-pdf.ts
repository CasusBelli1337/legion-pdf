/**
 * The redaction report as a one-file PDF the attorney can keep with the matter.
 *
 * When the report is not meant to name the redacted terms, that is PROVED on
 * the finished bytes — the same search the redaction itself had to pass — so a
 * term cannot ride into the report through a file name, a property or a line
 * this module did not anticipate.
 */

import { plainDateTime } from '@shared/plain-date';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { createPdf, savePdf } from '@core/ops';
import { PRODUCT_NAME } from '@shared/product';
import { findTermCarriers } from './carriers';
import { countEachOccurrence } from './residue-scan';
import { reportSections } from './report-lines';
import type { ReportInput } from './report-lines';

const PAGE = { width: 612, height: 792, margin: 64 };
const BODY = 10.5;
const LEADING = 15;

interface Pen {
  document: PDFDocument;
  page: PDFPage;
  y: number;
  regular: PDFFont;
  bold: PDFFont;
}

/** Characters the built-in font cannot draw become "?" rather than an error. */
function drawable(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet());
  return [...text].map((char) => (supported.has(char.codePointAt(0) ?? 0) ? char : '?')).join('');
}

function wrap(font: PDFFont, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line === '' ? word : `${line} ${word}`;
    if (font.widthOfTextAtSize(next, BODY) > width && line !== '') {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line !== '') lines.push(line);
  return lines;
}

function write(pen: Pen, text: string, font: PDFFont, size = BODY, indent = 0): void {
  const width = PAGE.width - PAGE.margin * 2 - indent;
  for (const line of wrap(font, drawable(font, text), width)) {
    if (pen.y < PAGE.margin) {
      pen.page = pen.document.addPage([PAGE.width, PAGE.height]);
      pen.y = PAGE.height - PAGE.margin;
    }
    pen.page.drawText(line, {
      x: PAGE.margin + indent,
      y: pen.y,
      size,
      font,
      color: rgb(0.1, 0.1, 0.12),
    });
    pen.y -= size === BODY ? LEADING : size + 8;
  }
}

/** The report PDF. Throws if a report meant to name no term turns out to contain one. */
export async function buildRedactionReport(input: ReportInput): Promise<Uint8Array> {
  const document = await createPdf();
  document.setTitle('Redaction report');
  const pen: Pen = {
    document,
    page: document.addPage([PAGE.width, PAGE.height]),
    y: PAGE.height - PAGE.margin,
    regular: await document.embedFont(StandardFonts.Helvetica),
    bold: await document.embedFont(StandardFonts.HelveticaBold),
  };
  write(pen, 'Redaction report', pen.bold, 18);
  write(pen, `Made by ${PRODUCT_NAME} on ${plainDateTime(input.createdAt)}.`, pen.regular);
  for (const section of reportSections(input)) {
    pen.y -= 6;
    write(pen, section.heading, pen.bold);
    for (const line of section.lines) write(pen, line, pen.regular, BODY, 10);
  }
  const bytes = await savePdf(document, 'redaction report');
  if (!input.includeTerms) await proveNoTerms(bytes, input);
  return bytes;
}

async function proveNoTerms(bytes: Uint8Array, input: ReportInput): Promise<void> {
  const terms = input.receipt.terms.map((term) => term.text).filter((term) => term.trim() !== '');
  const counted = countEachOccurrence(bytes, terms);
  const carriers = findTermCarriers(await PDFDocument.load(bytes), terms);
  const leaked = terms.filter((term) => (counted.get(term) ?? 0) > 0);
  if (leaked.length > 0 || carriers.length > 0) {
    throw new Error(
      'The report was not saved: it would have named a redacted term, and it was asked not to.'
    );
  }
}
