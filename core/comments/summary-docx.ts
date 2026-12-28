/**
 * The comments summary as a Word file: a heading, the document's name, the
 * date, the count line, and a table (Page, Quoted text, Comment, Author, Date)
 * on landscape Letter so five columns have room. The header row repeats on
 * every page. Word wraps long notes and draws any script its fonts can, so
 * nothing is replaced here.
 *
 * The file proves itself before it is handed over: it is unzipped and its
 * table must hold exactly one row per comment plus the header.
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { documentXmlOf } from '../export/verify';
import { SUMMARY_HEADINGS, noteCell } from './summary-model';
import type { CommentSummary, SummaryRow } from './summary-model';
import { countOf } from '@shared/plural';

/** Landscape Letter less 0.75-inch margins, in twentieths of a point. */
const MARGIN = 1080;
/** Page, Quoted text, Comment, Author, Date: wide enough that "Dec 14, 2026, 10:30 AM" stays on one line. */
const COLUMN_WIDTHS = [700, 3700, 5180, 1800, 2300] as const;
const TABLE_WIDTH = COLUMN_WIDTHS.reduce((sum, width) => sum + width, 0);
const BODY_SIZE = 20;
const HEADER_FILL = 'E8E1EA';

function cellParagraphs(text: string, bold = false): Paragraph[] {
  return text
    .split(/\r?\n/)
    .map(
      (line) => new Paragraph({ children: [new TextRun({ text: line, bold, size: BODY_SIZE })] })
    );
}

function cell(text: string, column: number, header = false): TableCell {
  return new TableCell({
    width: { size: COLUMN_WIDTHS[column] ?? 0, type: WidthType.DXA },
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    ...(header ? { shading: { type: ShadingType.CLEAR, fill: HEADER_FILL, color: 'auto' } } : {}),
    children: cellParagraphs(text, header),
  });
}

function rowCells(row: SummaryRow): string[] {
  return [String(row.page), row.quote, noteCell(row), row.author, row.date];
}

function summaryTable(rows: readonly SummaryRow[]): Table {
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: SUMMARY_HEADINGS.map((heading, column) => cell(heading, column, true)),
  });
  return new Table({
    width: { size: TABLE_WIDTH, type: WidthType.DXA },
    columnWidths: [...COLUMN_WIDTHS],
    rows: [
      header,
      ...rows.map(
        (row) => new TableRow({ children: rowCells(row).map((text, column) => cell(text, column)) })
      ),
    ],
  });
}

function line(text: string, options: { bold?: boolean; size?: number } = {}): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: [new TextRun({ text, bold: options.bold ?? false, size: options.size ?? 22 })],
  });
}

function bodyOf(summary: CommentSummary): Array<Paragraph | Table> {
  const heading = new Paragraph({
    heading: HeadingLevel.HEADING_1,
    alignment: AlignmentType.LEFT,
    // Word's Heading 1 is blue; the title stays black like the rest of the page.
    children: [new TextRun({ text: summary.title, bold: true, size: 32, color: '000000' })],
  });
  const intro = [
    heading,
    line(summary.documentName, { bold: true }),
    line(summary.prepared),
    line(summary.countLine),
  ];
  return summary.rows.length === 0 ? intro : [...intro, summaryTable(summary.rows)];
}

/** Rows the file's table holds, header excluded. */
export async function docxSummaryRows(bytes: Uint8Array): Promise<number> {
  const xml = await documentXmlOf(bytes);
  const rows = xml.match(/<w:tr[\s>]/g)?.length ?? 0;
  return Math.max(0, rows - 1);
}

export async function summaryDocx(summary: CommentSummary): Promise<Uint8Array> {
  const document = new Document({
    creator: 'Legion PDF',
    title: `${summary.title} – ${summary.documentName}`,
    styles: { default: { document: { run: { font: 'Calibri', size: BODY_SIZE } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840, orientation: PageOrientation.LANDSCAPE },
            margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          },
        },
        children: bodyOf(summary),
      },
    ],
  });
  const bytes = new Uint8Array(await Packer.toBuffer(document));
  const written = await docxSummaryRows(bytes);
  if (bytes.byteLength === 0 || written !== summary.rows.length) {
    throw new Error(
      `The Word summary holds ${countOf(written, 'comment')} of ${countOf(summary.rows.length, 'listed comment')}. ` +
        'Nothing was saved.'
    );
  }
  return bytes;
}
