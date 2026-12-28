// The fictional opposing firm's template pieces for make-filing.mjs: its
// paragraph styles on Word's exact 24-point grid, the attorney block, the ruled
// caption table and the ruled service list. They live apart from the brief's
// text so each file stays within the repo's size limits.
import {
  AlignmentType,
  BorderStyle,
  HeightRule,
  LineRuleType,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export const BODY_FONT = 'Century Schoolbook';
const HEAD_FONT = 'Arial';
const NIL = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
const LINE = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const NO_BORDERS = { top: NIL, bottom: NIL, left: NIL, right: NIL };
const RULED = { top: LINE, bottom: LINE, left: LINE, right: LINE };
// Where the firm's template sets the signature column.
const SIGNATURE_TAB = [{ type: 'left', position: 5040 }];

export const text = (value, extra = {}) =>
  new TextRun({ text: value, font: BODY_FONT, size: 24, ...extra });
export const exact = (lines = 1) => ({
  line: 480 * lines,
  lineRule: LineRuleType.EXACT,
  before: 0,
  after: 0,
});

export function body(value, options = {}) {
  return new Paragraph({
    spacing: exact(),
    alignment: AlignmentType.JUSTIFIED,
    indent: { firstLine: 720 },
    ...options,
    children: options.children ?? [text(value)],
  });
}

export function heading(value) {
  return new Paragraph({
    spacing: exact(),
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ text: value, font: HEAD_FONT, size: 24, bold: true })],
  });
}

export function subheading(value) {
  return new Paragraph({
    spacing: exact(),
    children: [new TextRun({ text: value, font: HEAD_FONT, size: 24, bold: true })],
  });
}

export function centered(value) {
  return new Paragraph({
    spacing: exact(),
    alignment: AlignmentType.CENTER,
    children: [text(value)],
  });
}

export const blank = () => new Paragraph({ spacing: exact(), children: [text('')] });

/** A signature-block line: everything after the tab lands in the signature column. */
export function tabbed(...runs) {
  return new Paragraph({ spacing: exact(), children: runs, tabStops: SIGNATURE_TAB });
}

function single(value, extra = {}) {
  return new Paragraph({
    spacing: { line: 240, lineRule: LineRuleType.EXACT, before: 0, after: 0 },
    children: [text(value, extra)],
  });
}

function cell(children, width, borders) {
  return new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    borders,
    margins: { top: 0, bottom: 0, left: 80, right: 80 },
  });
}

export function attorneyBlock() {
  return [
    'DESMOND K. ARBUTHNOT (SBN 999042)',
    'darbuthnot@ferrante-lowe.example',
    'FERRANTE, LOWE & ARBUTHNOT LLP',
    '900 Imaginary Street, 9th Floor',
    'San Jose, California 95131',
    'Telephone: (408) 555-0177',
    '',
    'Attorneys for Defendant',
    'HALVERSON DYNAMICS, INC.',
  ].map((line) => single(line));
}

function partiesCell() {
  return cell(
    [
      single('MARGARET OKONKWO-REYES, an individual,'),
      single(''),
      single('Plaintiff,', {}),
      single(''),
      single('     vs.'),
      single(''),
      single('HALVERSON DYNAMICS, INC., a Delaware corporation; and DOES 1 through 20, inclusive,'),
      single(''),
      single('Defendants.'),
    ],
    4680,
    { top: NIL, left: NIL, right: LINE, bottom: LINE }
  );
}

function titleCell() {
  return cell(
    [
      single('Case No. 26CV-LP0412'),
      single(''),
      single(
        "DEFENDANT HALVERSON DYNAMICS, INC.'S OPPOSITION TO PLAINTIFF'S MOTION TO COMPEL FURTHER RESPONSES TO SPECIAL INTERROGATORIES, SET ONE",
        { bold: true }
      ),
      single(''),
      single('Date:      November 14, 2026'),
      single('Time:      9:00 a.m.'),
      single('Dept.:     7'),
      single('Judge:     Hon. Dolores A. Marchetti'),
    ],
    4680,
    NO_BORDERS
  );
}

export function caption() {
  return new Table({
    layout: TableLayoutType.FIXED,
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [4680, 4680],
    borders: { ...NO_BORDERS, insideHorizontal: NIL, insideVertical: NIL },
    rows: [
      new TableRow({
        height: { value: 480 * 8, rule: HeightRule.EXACT },
        children: [partiesCell(), titleCell()],
      }),
    ],
  });
}

const SERVICE_WIDTHS = [3600, 3600, 2160];
const SERVICE_ROWS = [
  ['Party served', 'Address', 'Method'],
  [
    'Priya N. Vanterpool, Esq.\nVanterpool & Ashe LLP',
    '100 Fictional Way, Suite 300\nSan Jose, CA 95126',
    'Electronic service',
  ],
  [
    'Clerk of the Court\nDept. 7',
    '200 Invented Avenue\nSan Jose, CA 95113',
    'Courtesy copy by mail',
  ],
];

function serviceRow(cells, rowIndex) {
  return new TableRow({
    height: { value: 480 * 2, rule: HeightRule.EXACT },
    children: cells.map((value, column) =>
      cell(
        value.split('\n').map((line) => single(line, rowIndex === 0 ? { bold: true } : {})),
        SERVICE_WIDTHS[column],
        RULED
      )
    ),
  });
}

export function serviceList() {
  return new Table({
    layout: TableLayoutType.FIXED,
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: SERVICE_WIDTHS,
    borders: { ...RULED, insideHorizontal: LINE, insideVertical: LINE },
    rows: SERVICE_ROWS.map(serviceRow),
  });
}
