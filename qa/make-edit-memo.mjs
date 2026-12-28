// A fictional litigation memo with the shapes text editing has to survive: a
// large title, a TO/FROM block, justified single- and double-spaced body text,
// bold headings, a bullet list, a numbered list, a three-column table, small
// print, and a footnote. `qa/fixtures/edit-memo-*.pdf` are this document as
// Word saves it and as "Microsoft Print to PDF" prints it (see
// docs/references/text-editing.md, "Fixtures").
//
//   node qa/make-edit-memo.mjs <out.docx>
import { writeFileSync } from 'node:fs';
import {
  AlignmentType,
  Document,
  FootnoteReferenceRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const TNR = 'Times New Roman';
const run = (text, extra = {}) => new TextRun({ text, font: TNR, size: 24, ...extra });
const para = (text, extra = {}, runExtra = {}) =>
  new Paragraph({ spacing: { after: 200 }, ...extra, children: [run(text, runExtra)] });
const heading = (text) =>
  new Paragraph({
    spacing: { before: 240, after: 120 },
    children: [run(text, { bold: true, size: 28, font: 'Calibri' })],
  });
const cell = (text, width, bold = false) =>
  new TableCell({
    width: { size: width, type: WidthType.DXA },
    children: [new Paragraph({ children: [run(text, { size: 22, bold })] })],
  });
const row = (cells, bold = false) =>
  new TableRow({ children: cells.map(([text, width]) => cell(text, width, bold)) });

const doc = new Document({
  footnotes: {
    1: {
      children: [
        new Paragraph({
          children: [
            run(
              'Ashford produced the wire confirmation on March 9, 2026, as ASH000412; Meridian has not disputed its authenticity.',
              { size: 20 }
            ),
          ],
        }),
      ],
    },
  },
  numbering: {
    config: [
      {
        reference: 'steps',
        levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: AlignmentType.LEFT }],
      },
    ],
  },
  sections: [
    {
      properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 240 },
          children: [run('CONFIDENTIAL MEMORANDUM', { bold: true, size: 48 })],
        }),
        para('TO:\tDana Whitlock, Ashford Holdings LLC'),
        para('FROM:\tLitigation Team'),
        para(
          'RE:\tAshford Holdings LLC v. Meridian Fabrication Corp. – breach of the supply agreement'
        ),
        heading('Summary'),
        para(
          'You asked whether Ashford may recover the deposit it paid Meridian under the supply agreement. In short, yes: Meridian missed the delivery date by more than sixty days, never cured, and the agreement makes time of the essence. The deposit was wired on March 3, 2026, and Meridian acknowledged receipt in writing the same week.',
          { alignment: AlignmentType.JUSTIFIED }
        ),
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 480 },
          children: [
            run(
              'Meridian will argue that the delay was excused by a shortage of rolled steel. The force majeure clause does not reach ordinary supply problems, and Meridian gave no notice within the ten days the clause requires.'
            ),
            new FootnoteReferenceRun(1),
            run(' We therefore expect the excuse to fail on the contract’s own terms.'),
          ],
        }),
        heading('Key dates'),
        new Table({
          width: { size: 9000, type: WidthType.DXA },
          rows: [
            row(
              [
                ['Date', 2000],
                ['Event', 4500],
                ['Source', 2500],
              ],
              true
            ),
            row([
              ['March 3, 2026', 2000],
              ['Ashford wires the deposit of $180,000 to Meridian', 4500],
              ['ASH000412', 2500],
            ]),
            row([
              ['April 14, 2026', 2000],
              ['Delivery date under section 4.2 passes without delivery', 4500],
              ['Agreement § 4.2', 2500],
            ]),
            row([
              ['June 20, 2026', 2000],
              ['Ashford sends written notice of termination', 4500],
              ['ASH000530', 2500],
            ]),
          ],
        }),
        heading('What we recommend'),
        ...[
          'Send a demand for return of the deposit with interest.',
          'Preserve the purchase orders, the wire confirmation and every email with Meridian’s plant manager.',
          'Calendar the four-year limitations period, which runs from April 14, 2026.',
        ].map((text) => new Paragraph({ bullet: { level: 0 }, children: [run(text)] })),
        para(''),
        ...[
          'Draft the complaint for breach of contract and money had and received.',
          'Serve Meridian through its registered agent in Sacramento.',
        ].map(
          (text) =>
            new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: [run(text)] })
        ),
        para(''),
        para(
          'This memorandum is protected by the attorney-client privilege and the work product doctrine. Do not forward it outside Ashford Holdings LLC.',
          {},
          { size: 18, italics: true }
        ),
      ],
    },
  ],
});

writeFileSync(process.argv[2] ?? 'edit-memo.docx', await Packer.toBuffer(doc));
