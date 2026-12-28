// A FICTIONAL brief's front matter and signature page, typed the way Word
// types them: a table of contents and a table of authorities whose page
// numbers sit at a right tab across a row of leader dots, headings whose
// numbers stand a tab from their titles, and blanks to sign drawn as
// underlined tabs — "By:" and a line, a date and a line, a line over a
// printed name. None of those is a word: a word count cannot miss them, so
// the fidelity suite counts them on their own (battery-rules.ts).
// Printed to PDF by real Word afterwards.
//
//   node qa/word-export/make-contents.mjs <out.docx>
import { writeFileSync } from 'node:fs';
import {
  AlignmentType,
  Document,
  Footer,
  LeaderType,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  TabStopType,
  TextRun,
  UnderlineType,
} from 'docx';

const FONT = 'Times New Roman';
const RIGHT = 9360; // the text width of a letter page with one-inch margins, twips
const spacing = { line: 276, lineRule: LineRuleType.AUTO, before: 0, after: 120 };
const text = (value, options = {}) =>
  new TextRun({ text: value, font: FONT, size: 24, ...options });

const centred = (value) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing,
    children: [text(value, { bold: true })],
  });

/** "II.<tab>TITLE ..... 4": number, title, leader dots, page number at the right tab. */
const entry = (number, title, page, indent = 0) =>
  new Paragraph({
    spacing,
    indent: { left: indent + 720, hanging: 720 },
    tabStops: [
      { type: TabStopType.LEFT, position: indent + 720 },
      { type: TabStopType.RIGHT, position: RIGHT, leader: LeaderType.DOT },
    ],
    children: [text(`${number}\t${title}\t${page}`)],
  });

/** An authority and the pages that cite it, across leader dots. */
const authority = (name, pages, italics = false) =>
  new Paragraph({
    spacing,
    indent: { left: 360, hanging: 360 },
    tabStops: [{ type: TabStopType.RIGHT, position: RIGHT, leader: LeaderType.DOT }],
    children: [text(name, { italics }), text(`\t${pages}`)],
  });

const heading = (number, title) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { ...spacing, before: 240 },
    children: [text(`${number}\t${title}`, { bold: true })],
  });

const body = (value) =>
  new Paragraph({
    spacing: { ...spacing, line: 480 },
    indent: { firstLine: 720 },
    children: [text(value)],
  });

/** A blank to write on: an underlined tab from where the text stops to the stop. */
const blank = (lead, from, to) =>
  new Paragraph({
    spacing: { ...spacing, before: 360, after: 0 },
    indent: { left: from },
    tabStops: [{ type: TabStopType.LEFT, position: to }],
    children: [text(lead), text('\t', { underline: { type: UnderlineType.SINGLE } })],
  });

const under = (value, from) =>
  new Paragraph({
    spacing: { ...spacing, after: 0 },
    indent: { left: from },
    children: [text(value)],
  });

const contents = [
  centred('TABLE OF CONTENTS'),
  new Paragraph({
    alignment: AlignmentType.RIGHT,
    spacing,
    children: [text('Page', { bold: true })],
  }),
  entry('I.', 'INTRODUCTION', '1'),
  entry('II.', 'STATEMENT OF FACTS', '2'),
  entry('A.', 'The Quillfeather Widget Order of March 2026', '2', 720),
  entry('B.', 'The Parties Exchange Letters and Reach No Agreement', '3', 720),
  entry('III.', 'ARGUMENT', '4'),
  entry('A.', 'The Notice Was Timely Under the Agreement the Parties Signed', '4', 720),
  entry('B.', 'No Showing of Prejudice Has Been Made', '6', 720),
  entry('IV.', 'CONCLUSION', '7'),
  centred(''),
  centred('TABLE OF AUTHORITIES'),
  new Paragraph({
    alignment: AlignmentType.RIGHT,
    spacing,
    children: [text('Page(s)', { bold: true })],
  }),
  new Paragraph({ spacing, children: [text('Cases', { bold: true })] }),
  authority(
    'Quillfeather Widgets, Inc. v. Brambleton Supply Co. (2099) 999 Cal.App.9th 1',
    '4, 5',
    true
  ),
  authority('Thistlewood v. Marrowby Holdings LLC (2098) 998 Cal.App.9th 100', '5', true),
  new Paragraph({ spacing, children: [text('Statutes', { bold: true })] }),
  authority('Imaginary Code, § 9999.010', '4'),
  authority('Imaginary Code, § 9999.020, subd. (b)', '6'),
];

const signature = [
  new Paragraph({
    children: [new PageBreak()],
    spacing: { line: 1, lineRule: LineRuleType.EXACT },
  }),
  heading('IV.', 'CONCLUSION'),
  body(
    'For the reasons above, Quillfeather Widgets, Inc. asks that the motion be denied in full, and that each side bear its own costs of the motion. Nothing in this fictional paper refers to a real person, company, court or case.'
  ),
  blank('Dated: ', 0, 2880),
  under('BRAMBLE, THISTLEWOOD & QUILL LLP', 4320),
  blank('By: ', 4320, RIGHT),
  under('Ottoline Q. Thistlewood', 4320 + 432),
  under('Attorneys for Defendant', 4320 + 432),
  body(
    'I declare under penalty of perjury that the foregoing is true and correct, and that this declaration was signed on the date written beside my name.'
  ),
  blank('', 4320, RIGHT),
  under('Peregrine A. Marrowby', 4320),
];

const footer = new Footer({
  children: [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20 })],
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
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      footers: { default: footer },
      children: [...contents, ...signature],
    },
  ],
});

writeFileSync(process.argv[2], await Packer.toBuffer(doc));
