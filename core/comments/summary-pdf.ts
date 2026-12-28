/**
 * The comments summary as a PDF: the same heading, count line and table as the
 * Word file, on landscape Letter, drawn with pdf-lib's built-in Helvetica.
 *
 * Long notes wrap inside their cell; a row taller than a whole page carries on
 * at the top of the next one under a repeated header. The built-in fonts speak
 * WinAnsi (Western European) only, so any other character – Chinese, Greek,
 * an emoji – is printed as "?" and COUNTED (core/ops/text-to-pdf.ts does the
 * same), and the receipt tells the attorney the Word summary keeps them.
 */

import { StandardFonts, rgb } from 'pdf-lib';
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import { createPdf, finish } from '../ops/pdf-io';
import { sanitize, wrapLine } from '../ops/text-to-pdf';
import { SUMMARY_HEADINGS, noteCell } from './summary-model';
import type { CommentSummary, SummaryRow } from './summary-model';
import { countOf } from '@shared/plural';

const PAGE = { width: 792, height: 612 };
const MARGIN = 40;
const FOOT = 28;
const COLUMNS = [40, 210, 270, 90, 102] as const;
const SIZE = 9;
const LEADING = SIZE * 1.3;
const PAD = 4;
const RULE = rgb(0.75, 0.75, 0.75);
const HEADER_FILL = rgb(0.91, 0.88, 0.92);
const MUTED = rgb(0.4, 0.4, 0.4);

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

export interface SummaryPdfDetail {
  rows: number;
  unprintable: number;
}

/** One cell's text as printable, wrapped lines; counts what had to become "?". */
function cellLines(text: string, width: number, font: PDFFont, detail: SummaryPdfDetail): string[] {
  const known = new Map<string, boolean>();
  return text.split(/\r?\n/).flatMap((source) => {
    const clean = sanitize(source.replace(/\t/g, '  '), font, known);
    detail.unprintable += clean.unprintable;
    return wrapLine(clean.text, font, SIZE, width - PAD * 2);
  });
}

class Sheet {
  page!: PDFPage;
  y = 0;
  constructor(
    private readonly document: PDFDocument,
    private readonly fonts: Fonts
  ) {}

  text(value: string, x: number, size: number, bold = false, color = rgb(0, 0, 0)): void {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    this.page.drawText(value, { x, y: this.y - size, size, font, color });
  }

  newPage(): void {
    this.page = this.document.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - MARGIN;
  }

  /** Lines that still fit above the footer. */
  room(): number {
    return Math.floor((this.y - MARGIN - FOOT - PAD * 2) / LEADING);
  }

  row(cells: readonly string[][], from: number, count: number, header = false): void {
    const height = count * LEADING + PAD * 2;
    const width = COLUMNS.reduce((sum, column) => sum + column, 0);
    if (header) {
      this.page.drawRectangle({ x: MARGIN, y: this.y - height, width, height, color: HEADER_FILL });
    }
    let x = MARGIN;
    cells.forEach((lines, column) => {
      lines.slice(from, from + count).forEach((line, index) => {
        const font = header ? this.fonts.bold : this.fonts.regular;
        const baseline = this.y - PAD - (index + 1) * LEADING + (LEADING - SIZE);
        this.page.drawText(line, { x: x + PAD, y: baseline, size: SIZE, font });
      });
      x += COLUMNS[column] ?? 0;
    });
    this.y -= height;
    const end = { x: MARGIN + width, y: this.y };
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end, thickness: 0.5, color: RULE });
  }
}

function headerCells(fonts: Fonts, detail: SummaryPdfDetail): string[][] {
  return SUMMARY_HEADINGS.map((heading, column) =>
    cellLines(heading, COLUMNS[column] ?? 0, fonts.bold, detail)
  );
}

function rowCells(row: SummaryRow, fonts: Fonts, detail: SummaryPdfDetail): string[][] {
  const texts = [String(row.page), row.quote, noteCell(row), row.author, row.date];
  return texts.map((text, column) => cellLines(text, COLUMNS[column] ?? 0, fonts.regular, detail));
}

/** Draws one row, starting new pages (header repeated) as it needs them. */
function drawRow(sheet: Sheet, cells: string[][], header: string[][]): void {
  const total = Math.max(1, ...cells.map((lines) => lines.length));
  const fullPage = (PAGE.height - MARGIN * 2 - FOOT) / LEADING - header.length - 4;
  // Only a row taller than a whole page is split; a shorter one moves down whole.
  if (sheet.room() < Math.min(total, fullPage)) startTablePage(sheet, header);
  for (let from = 0; from < total;) {
    if (sheet.room() < 1) startTablePage(sheet, header);
    const count = Math.min(sheet.room(), total - from);
    sheet.row(cells, from, count);
    from += count;
  }
}

function startTablePage(sheet: Sheet, header: string[][]): void {
  sheet.newPage();
  sheet.row(header, 0, Math.max(...header.map((lines) => lines.length)), true);
}

function drawIntro(
  sheet: Sheet,
  font: PDFFont,
  summary: CommentSummary,
  detail: SummaryPdfDetail
): void {
  const known = new Map<string, boolean>();
  const clean = (value: string): string => {
    const result = sanitize(value, font, known);
    detail.unprintable += result.unprintable;
    return result.text;
  };
  sheet.newPage();
  sheet.text(clean(summary.title), MARGIN, 16, true);
  sheet.y -= 24;
  sheet.text(clean(summary.documentName), MARGIN, 11, true);
  sheet.y -= 16;
  sheet.text(clean(summary.prepared), MARGIN, SIZE, false, MUTED);
  sheet.y -= 14;
  sheet.text(clean(summary.countLine), MARGIN, SIZE);
  sheet.y -= 20;
}

function drawFooters(document: PDFDocument, fonts: Fonts, name: string): void {
  const pages = document.getPages();
  const known = new Map<string, boolean>();
  const label = sanitize(`Comments summary – ${name}`, fonts.regular, known).text;
  pages.forEach((page, index) => {
    const text = `${label} – page ${index + 1} of ${pages.length}`;
    page.drawText(text, { x: MARGIN, y: MARGIN - 12, size: 8, font: fonts.regular, color: MUTED });
  });
}

export async function summaryPdf(summary: CommentSummary) {
  const document = await createPdf();
  document.setTitle(`${summary.title} – ${summary.documentName}`);
  document.setCreator('Legion PDF');
  const fonts: Fonts = {
    regular: await document.embedFont(StandardFonts.Helvetica),
    bold: await document.embedFont(StandardFonts.HelveticaBold),
  };
  const detail: SummaryPdfDetail = { rows: 0, unprintable: 0 };
  const sheet = new Sheet(document, fonts);
  drawIntro(sheet, fonts.regular, summary, detail);
  if (summary.rows.length > 0) {
    const header = headerCells(fonts, detail);
    sheet.row(header, 0, Math.max(...header.map((lines) => lines.length)), true);
    for (const row of summary.rows) {
      drawRow(sheet, rowCells(row, fonts, detail), header);
      detail.rows += 1;
    }
  }
  drawFooters(document, fonts, summary.documentName);
  if (detail.rows !== summary.rows.length) {
    throw new Error(
      `The PDF summary drew ${countOf(detail.rows, 'comment')} of ${countOf(summary.rows.length, 'listed comment')}. ` +
        'Nothing was saved.'
    );
  }
  const pages = document.getPageCount();
  return finish(document, 1, pages, detail, 'comments summary');
}
