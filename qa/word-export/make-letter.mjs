// A FICTIONAL two-page letter on a firm's letterhead, typed in Word with
// half-inch margins at the top: the letterhead's names, firm and addresses
// stand within two thirds of an inch of the paper's edge on the FIRST page
// only (text there is the page's own, not a running head), in three blocks
// side by side whose lines do not share baselines (set one under another
// they add up to more than the page holds), over single-spaced paragraphs
// and a "Page 1 of 2" foot that does repeat. Printed to PDF by real Word.
//
//   node qa/word-export/make-letter.mjs <out.docx>
import { writeFileSync } from 'node:fs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const FONT = 'Times New Roman';
const NIL = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NIL, bottom: NIL, left: NIL, right: NIL };
const text = (value, extra = {}) => new TextRun({ text: value, font: FONT, size: 24, ...extra });

/** One block of the letterhead: lines of `size` half-points on an exact `pitch` twentieths. */
const block = (lines, size, pitch, alignment) =>
  new TableCell({
    borders: NO_BORDERS,
    width: { size: 3600, type: WidthType.DXA },
    children: lines.map(
      (line) =>
        new Paragraph({
          alignment,
          spacing: { line: pitch, lineRule: LineRuleType.EXACT, before: 0, after: 0 },
          children: [new TextRun({ text: line, font: 'Arial', size, color: '1F3864' })],
        })
    ),
  });

const letterhead = new Table({
  width: { size: 10800, type: WidthType.DXA },
  borders: { ...NO_BORDERS, insideHorizontal: NIL, insideVertical: NIL },
  rows: [
    new TableRow({
      children: [
        block(
          [
            'OTTOLINE Q. THISTLEWOOD',
            'PEREGRINE A. MARROWBY',
            'CORDELIA BRAMBLE',
            'Of counsel: Lysander Quill',
          ],
          14,
          190,
          AlignmentType.LEFT
        ),
        block(
          ['BRAMBLE, THISTLEWOOD & QUILL LLP', 'Attorneys at Law'],
          22,
          300,
          AlignmentType.CENTER
        ),
        block(
          [
            'ottoline@btq-law.example',
            'peregrine@btq-law.example',
            'T: (916) 555-0134',
            'F: (916) 555-0135',
            '900 Imaginary Street, Sacramento',
          ],
          14,
          170,
          AlignmentType.RIGHT
        ),
      ],
    }),
  ],
});

const single = { line: 276, lineRule: LineRuleType.EXACT, before: 0, after: 0 };
const line = (value, extra = {}) =>
  new Paragraph({ spacing: single, children: [text(value, extra)] });
const gap = () => new Paragraph({ spacing: single, children: [] });
const para = (value) =>
  new Paragraph({ spacing: single, alignment: AlignmentType.JUSTIFIED, children: [text(value)] });

const SENTENCES = [
  'After our letter of January 21 we received your comments to the effect that more evidence was wanted before the neighbors would take up the matters we raised.',
  'The matters are plain to anyone who walks the shared drive after rain: water gathers on the upslope lots and runs across the drive onto our clients’ lot.',
  'At your request we have nonetheless obtained a second opinion, which confirms the first, and we would welcome a meeting on the ground with both engineers present.',
  'Our clients remain willing to work toward a shared solution and are not, at this point, asking to be paid for what has already been lost.',
  'If the neighbors as a group see no problem to address, however, our clients will have no choice but to ask a court to address it for them.',
];
const paragraphs = Array.from({ length: 11 }, (_, index) => [
  para(`${SENTENCES[index % 5]} ${SENTENCES[(index + 2) % 5]} ${SENTENCES[(index + 3) % 5]}`),
  gap(),
]).flat();

const footer = new Footer({
  children: [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
          font: FONT,
          size: 20,
        }),
      ],
    }),
  ],
});

const doc = new Document({
  creator: 'Bramble, Thistlewood & Quill LLP',
  styles: { default: { document: { run: { font: FONT, size: 24 } } } },
  sections: [
    {
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 500, right: 1440, bottom: 1300, left: 1440, header: 300, footer: 500 },
        },
      },
      footers: { default: footer },
      children: [
        letterhead,
        gap(),
        gap(),
        new Paragraph({
          spacing: single,
          alignment: AlignmentType.CENTER,
          children: [text('March 17, 2099')],
        }),
        gap(),
        line('VIA U.S. MAIL AND ELECTRONIC MAIL', { bold: true, italics: true }),
        gap(),
        line('Barnaby Quillfeather'),
        line('14 Nowhere Lane'),
        line('Sampleton, CA 99999'),
        gap(),
        new Paragraph({
          spacing: single,
          indent: { left: 1440, hanging: 720 },
          children: [
            text('Re:\tFollow-up on the drainage across the shared drive at 12 Nowhere Lane', {
              bold: true,
            }),
          ],
        }),
        gap(),
        line('Dear Mr. Quillfeather:'),
        gap(),
        ...paragraphs,
        line('Sincerely,'),
        gap(),
        gap(),
        line('Ottoline Q. Thistlewood'),
      ],
    },
  ],
});

writeFileSync(process.argv[2], await Packer.toBuffer(doc));
