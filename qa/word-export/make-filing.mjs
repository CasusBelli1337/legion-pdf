// A FICTIONAL opposition brief the way another firm's Word template makes one:
// Word's own line numbering (not a header table), Century Schoolbook body,
// Arial headings, two footnotes, a ruled caption table, a signature block, a
// running head, and a proof of service with a ruled service list — the mix an
// opposing-counsel filing arrives with. Printed to PDF by real Word afterwards.
// The template's styles and tables are in filing-parts.mjs.
//
//   node qa/word-export/make-filing.mjs <out.docx>
import { writeFileSync } from 'node:fs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  FootnoteReferenceRun,
  Header,
  LineNumberRestartFormat,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  TextRun,
} from 'docx';
import {
  BODY_FONT,
  attorneyBlock,
  blank,
  body,
  caption,
  centered,
  heading,
  serviceList,
  subheading,
  tabbed,
  text,
} from './filing-parts.mjs';

const front = [
  ...attorneyBlock(),
  centered('SUPERIOR COURT OF THE STATE OF CALIFORNIA'),
  centered('COUNTY OF SANTA CLARA'),
  caption(),
  blank(),
];

const argument = [
  heading('I.  INTRODUCTION'),
  body(
    'Plaintiff\'s motion treats twenty-two interrogatories as if they were one. They are not. Halverson Dynamics, Inc. ("Halverson") answered the four interrogatories that asked for facts it possesses, objected to the eleven that ask it to identify every employee who ever "reviewed, considered, or discussed" a component in a product line it has sold for nine years, and offered, twice in writing, to answer narrowed versions of the rest.',
    {
      children: [
        text(
          'Plaintiff\'s motion treats twenty-two interrogatories as if they were one. They are not. Halverson Dynamics, Inc. ("Halverson") answered the four interrogatories that asked for facts it possesses, objected to the eleven that ask it to identify every employee who ever "reviewed, considered, or discussed" a component in a product line it has sold for nine years,'
        ),
        new FootnoteReferenceRun(1),
        text(' and offered, twice in writing, to answer narrowed versions of the rest.'),
      ],
    }
  ),
  body(
    'Plaintiff rejected both offers and filed this motion. The Court should deny it, or at most order responses to the narrowed interrogatories Halverson has already agreed to answer, and should deny the request for sanctions.'
  ),
  heading('II.  ARGUMENT'),
  subheading('A.   The Interrogatories Are Overbroad as Written.'),
  body(
    'An interrogatory must be "full and complete in and of itself" and may not be "unduly burdensome or oppressive." (Code Civ. Proc., §§ 2030.060, subd. (d), 2030.090, subd. (b).) Special Interrogatory No. 3 asks Halverson to "IDENTIFY every PERSON who reviewed, considered, evaluated, tested, or discussed the WIRING HARNESS at any time." The defined term "WIRING HARNESS" covers every harness assembly in every Model 300-series unit since 2017. Halverson has manufactured roughly 140,000 of them.'
  ),
  body(
    'Plaintiff\'s reply to this objection was to propose limiting the interrogatory to the eleven months before her purchase — which Halverson accepted in writing on August 26, 2026. (Declaration of Desmond K. Arbuthnot ("Arbuthnot Decl.") ¶ 4, Ex. 1.) The motion does not mention that letter.',
    {
      children: [
        text(
          'Plaintiff\'s reply to this objection was to propose limiting the interrogatory to the eleven months before her purchase — which Halverson accepted in writing on August 26, 2026. (Declaration of Desmond K. Arbuthnot ("Arbuthnot Decl.") ¶ 4, Ex. 1.) The motion does not mention that letter.'
        ),
        new FootnoteReferenceRun(2),
      ],
    }
  ),
  subheading('B.   Sanctions Are Not Warranted.'),
  body(
    'Sanctions may not be imposed where the party opposing the motion "acted with substantial justification." (Code Civ. Proc., § 2030.300, subd. (d).) A party that answers what it can, objects with reasons, and agrees in writing to the narrowing the propounding party itself proposed has acted with substantial justification by any measure.'
  ),
  heading('III.  CONCLUSION'),
  body(
    "Halverson respectfully requests that the Court deny the motion, or in the alternative order further responses only to Special Interrogatories Nos. 3, 4, 7, and 12 as narrowed in the parties' correspondence of August 26, 2026, and deny sanctions."
  ),
  blank(),
  tabbed(text('Dated: October 30, 2026'), text('\tFERRANTE, LOWE & ARBUTHNOT LLP')),
  blank(),
  tabbed(text('\tBy:  ______________________________')),
  tabbed(text('\t        Desmond K. Arbuthnot')),
  tabbed(text('\t        Attorneys for Defendant')),
];

const proofOfService = [
  new Paragraph({
    children: [new PageBreak()],
    spacing: { line: 1, lineRule: LineRuleType.EXACT, before: 0, after: 0 },
  }),
  heading('PROOF OF SERVICE'),
  body(
    'I am employed in the County of Santa Clara, State of California. I am over the age of eighteen and not a party to this action. My business address is 900 Imaginary Street, 9th Floor, San Jose, California 95131.'
  ),
  body(
    "On October 30, 2026, I served the foregoing DEFENDANT HALVERSON DYNAMICS, INC.'S OPPOSITION TO PLAINTIFF'S MOTION TO COMPEL FURTHER RESPONSES TO SPECIAL INTERROGATORIES, SET ONE on the interested parties in this action as follows:"
  ),
  serviceList(),
  blank(),
  body(
    'I declare under penalty of perjury under the laws of the State of California that the foregoing is true and correct. Executed on October 30, 2026, at San Jose, California.'
  ),
  blank(),
  tabbed(text('\t______________________________')),
  tabbed(text('\t        Rosalind Achebe-Marr')),
];

const footnote = (value) => ({
  children: [
    new Paragraph({ children: [new TextRun({ text: value, font: BODY_FONT, size: 20 })] }),
  ],
});

const runningHead = new Header({
  children: [
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [
        new TextRun({
          text: 'Okonkwo-Reyes v. Halverson Dynamics, Inc. — Case No. 26CV-LP0412',
          font: BODY_FONT,
          size: 18,
        }),
      ],
    }),
  ],
});

const pageFooter = new Footer({
  children: [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: '000000', space: 4 } },
      children: [new TextRun({ children: [PageNumber.CURRENT], font: BODY_FONT, size: 20 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: "DEFENDANT'S OPPOSITION TO MOTION TO COMPEL FURTHER RESPONSES TO SPECIAL INTERROGATORIES, SET ONE",
          font: BODY_FONT,
          size: 16,
        }),
      ],
    }),
  ],
});

const doc = new Document({
  creator: 'Ferrante, Lowe & Arbuthnot LLP',
  styles: { default: { document: { run: { font: BODY_FONT, size: 24 } } } },
  footnotes: {
    1: footnote(
      ' Interrogatories Nos. 3 through 9, 12, 14, and 17 through 22 all incorporate the same defined terms. (Arbuthnot Decl., Ex. 2.)'
    ),
    2: footnote(
      ' The letter is attached as Exhibit 1 to the Arbuthnot Declaration filed with this opposition.'
    ),
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 1440, bottom: 1080, left: 2160, right: 1440, header: 540, footer: 540 },
        },
        lineNumbers: { countBy: 1, restart: LineNumberRestartFormat.NEW_PAGE, distance: 720 },
      },
      headers: { default: runningHead },
      footers: { default: pageFooter },
      children: [...front, ...argument, ...proofOfService],
    },
  ],
});

const out = process.argv[2];
writeFileSync(out, await Packer.toBuffer(doc));
console.error('wrote', out);
