// A FICTIONAL attorney declaration with two exhibits, as a .docx for
// LibreOffice to print: headings (they become the PDF's bookmarks), numbered
// paragraphs, exhibit slip sheets, an account statement table and a letter.
// The two terms the proof redacts sit in the body, in a heading (so in a
// bookmark), in a table and in the document properties.
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const FONT = 'Liberation Serif';
const run = (text, extra = {}) => new TextRun({ text, font: FONT, size: 24, ...extra });
const para = (text, extra = {}) =>
  new Paragraph({ spacing: { after: 200, line: 360 }, children: [run(text)], ...extra });
const centered = (text, extra = {}) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 120 },
    children: [run(text, extra)],
  });
const heading = (text) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    // LibreOffice builds the PDF bookmarks from the outline level, not the style name.
    outlineLevel: 0,
    alignment: AlignmentType.CENTER,
    spacing: { before: 240, after: 240 },
    children: [run(text, { bold: true, color: '000000' })],
  });
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

function slipSheet(letter, title) {
  return [
    pageBreak(),
    ...Array.from({ length: 9 }, () => para('')),
    heading(`EXHIBIT ${letter} – ${title}`),
    pageBreak(),
  ];
}

const LINE = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE };

function ledger(rows) {
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    rows: rows.map(
      (cells, index) =>
        new TableRow({
          children: cells.map(
            (cell) =>
              new TableCell({
                borders: BORDERS,
                width: { size: 9000 / cells.length, type: WidthType.DXA },
                children: [
                  new Paragraph({ children: [run(cell, { bold: index === 0, size: 20 })] }),
                ],
              })
          ),
        })
    ),
  });
}

function declarationText({ name, account }) {
  return [
    centered('SUPERIOR COURT OF THE STATE OF CALIFORNIA'),
    centered('COUNTY OF SANTA CLARA'),
    para(''),
    para('MARGARET OKONKWO-REYES, Plaintiff, vs. HALVERSON DYNAMICS, INC., Defendant.'),
    para('Case No. 26CV-LP0412'),
    heading('DECLARATION OF PRIYA N. VANTERPOOL'),
    para('I, Priya N. Vanterpool, declare:'),
    para(
      '1.  I am an attorney licensed to practice in California and counsel of record for plaintiff Margaret Okonkwo-Reyes. I have personal knowledge of the facts below and could testify to them.'
    ),
    para(
      `2.  On August 19, 2026, defendant produced the account statement of its former bookkeeper, Dana ${name}, for the account ending in the digits shown in Exhibit A. A true copy of that statement is attached as Exhibit A. The full account number, ${account}, appears on its first line.`
    ),
    para(
      `3.  Ms. ${name} is not a party to this action. Plaintiff does not rely on her personal finances, and her name and account number are redacted from the public version of this declaration under California Rules of Court, rule 1.201.`
    ),
    para(
      `4.  On September 3, 2026, I wrote to defense counsel about the statement. A true copy of my letter is attached as Exhibit B. Defense counsel has not answered it. The letter refers to Ms. ${name} by name and to account ${account}.`
    ),
    para(
      'I declare under penalty of perjury under the laws of the State of California that the foregoing is true and correct. Executed on September 22, 2026, at San Jose, California.'
    ),
    para(''),
    para('______________________________'),
    para('Priya N. Vanterpool'),
  ];
}

function exhibitA({ name, account }) {
  return [
    ...slipSheet('A', `${name} account statement`),
    centered('SALLOWMERE CREDIT UNION (fictional)', { bold: true }),
    para(`Statement of account ${account}`),
    para(`Member: Dana ${name}, 88 Nowhere Lane, Sampleton, California`),
    ledger([
      ['Date', 'Description', 'Amount', 'Balance'],
      ['03/02/2024', 'Payroll deposit – Halverson Dynamics', '4,210.00', '9,880.14'],
      ['03/09/2024', `Transfer to ${account}`, '1,500.00', '8,380.14'],
      ['03/15/2024', 'Vendor refund – harness assembly', '12,400.00', '20,780.14'],
      ['03/28/2024', `Withdrawal – D. ${name}`, '12,000.00', '8,780.14'],
    ]),
  ];
}

function exhibitB({ name, account }) {
  return [
    ...slipSheet('B', 'Letter to defense counsel'),
    para('VANTERPOOL & ASHE LLP'),
    para('September 3, 2026'),
    para(
      'Thaddeus R. Arbuthnot, Esq., Arbuthnot Kline LLP, 900 Imaginary Street, Sampleton, California 99999'
    ),
    para('Re: Okonkwo-Reyes v. Halverson Dynamics, Inc., No. 26CV-LP0412'),
    para(
      `Dear Mr. Arbuthnot: Your client produced the statement of Dana ${name} without a privacy designation. Please confirm by September 10 whether Halverson contends that account ${account} was a company account.`
    ),
    para('Very truly yours, Priya N. Vanterpool'),
  ];
}

/** The .docx bytes. `name` and `account` are the two terms the proof redacts. */
export function declarationDocx(terms) {
  const margin = { top: 1440, bottom: 1440, left: 1440, right: 1440 };
  const doc = new Document({
    creator: 'Priya N. Vanterpool',
    lastModifiedBy: 'Marcus Ashe',
    title: 'Vanterpool declaration ISO motion to compel',
    subject: `${terms.name} statement – draft 3`,
    keywords: `privacy, ${terms.account}`,
    description: 'Fictional declaration for the Legion PDF release proof',
    sections: [
      {
        properties: { page: { margin } },
        children: [...declarationText(terms), ...exhibitA(terms), ...exhibitB(terms)],
      },
    ],
  });
  return Packer.toBuffer(doc);
}
