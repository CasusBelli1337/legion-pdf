// FICTIONAL declaration on pleading paper, with two exhibits (a deposition
// transcript page and a wire confirmation). Every name, firm, bank, number and
// case number is invented; phone numbers are in the 555-01xx fiction range and
// addresses use the reserved .example domain.
import {
  PDFDocument,
  rgb,
  fonts,
  pleadingPage,
  paragraph,
  lineY,
  centre,
  LEFT,
  RIGHT,
  W,
  H,
  bookmarks,
  wrap,
} from './pleading.mjs';

export const CASE_NO = 'Case No. 26CV-LP0412';
export const NONPARTY = 'Corinne Halvorsen-Pike';
export const ACCOUNT = '7731-0058-2246';
const FOOTER = "DECLARATION OF DANA WHITLOCK ISO PLAINTIFF'S MOTION FOR SUMMARY ADJUDICATION";

const COUNSEL = [
  'HELENA M. KASTRUP (SBN 999041)',
  'hkastrup@kastrup-vale.example',
  'KASTRUP & VALE LLP',
  '900 Imaginary Street, Suite 1800',
  'Sampleton, California 99999',
  'Telephone: (408) 555-0163',
];

/** The x of the caption's column of parentheses. */
const COLUMN = 300;

const PARTIES = [
  ['ASHFORD HOLDINGS LLC, a California limited liability company,', 0],
  ['', 0],
  ['Plaintiff,', 100],
  ['', 0],
  ['v.', 40],
  ['', 0],
  ['MERIDIAN FABRICATION CORP., a Delaware corporation; and DOES 1 through 20, inclusive,', 0],
  ['', 0],
  ['Defendants.', 100],
];

const PAPER_TITLE =
  "DECLARATION OF DANA WHITLOCK IN SUPPORT OF PLAINTIFF'S MOTION FOR SUMMARY ADJUDICATION";

const HEARING = [
  '',
  'Date:  February 11, 2027',
  'Time:  9:00 a.m.',
  'Dept.:  22',
  '',
  'Action Filed:  April 30, 2026',
  'Trial Date:  None set',
];

const at = (page, font, text, x, y) => page.drawText(text, { x, y, size: 12, font });
const rowsOf = (font, text, width) => (text === '' ? [''] : wrap(font, text, 12, width));

function captionLeft(page, f) {
  let row = 0;
  for (const [text, indent] of PARTIES) {
    for (const line of rowsOf(f.roman, text, COLUMN - LEFT - 8 - indent))
      at(page, f.roman, line, LEFT + indent, lineY(13, row++));
  }
  for (let i = 0; i < row; i++) at(page, f.roman, ')', COLUMN, lineY(13, i));
  const y = lineY(13, row - 1) - 6;
  page.drawLine({ start: { x: LEFT, y }, end: { x: COLUMN + 4, y }, thickness: 0.6 });
}

function captionRight(page, f) {
  const entries = [
    [CASE_NO, f.roman],
    ['', f.roman],
    [PAPER_TITLE, f.bold],
    ...HEARING.map((text) => [text, f.roman]),
  ];
  let row = 0;
  for (const [text, font] of entries) {
    for (const line of rowsOf(font, text, RIGHT - COLUMN - 16))
      at(page, font, line, COLUMN + 16, lineY(13, row++));
  }
}

function captionPage(pdf, f) {
  const p = pleadingPage(pdf, f, FOOTER, 1);
  COUNSEL.forEach((row, i) => at(p, f.roman, row, LEFT, lineY(1 + i)));
  at(p, f.roman, 'Attorneys for Plaintiff', LEFT, lineY(8));
  at(p, f.roman, 'ASHFORD HOLDINGS LLC', LEFT, lineY(8, 1));
  centre(p, f.bold, 'SUPERIOR COURT OF THE STATE OF CALIFORNIA', 12, lineY(10));
  centre(p, f.bold, 'COUNTY OF SANTA CLARA', 12, lineY(11));
  captionLeft(p, f);
  captionRight(p, f);
  at(p, f.roman, 'I, Dana Whitlock, declare:', LEFT + 36, lineY(20));
  const next = paragraph(
    p,
    f.roman,
    '1.  I am the Chief Operating Officer of plaintiff Ashford Holdings LLC ("Ashford"). I have personal knowledge of the facts stated in this declaration and, if called as a witness, could and would testify competently to them.',
    21
  );
  paragraph(
    p,
    f.roman,
    '2.  On January 9, 2026, Ashford and defendant Meridian Fabrication Corp. ("Meridian") signed a written supply agreement for 2,400 rolled-steel housings. Section 4.2 of the agreement required delivery no later than April 14, 2026.',
    next
  );
}

function bodyPage(pdf, f) {
  const p = pleadingPage(pdf, f, FOOTER, 2);
  let n = 1;
  n = paragraph(
    p,
    f.roman,
    `3.  Ashford paid Meridian a deposit of $180,000 on March 3, 2026. The deposit was wired from an account held by ${NONPARTY}, a guarantor who is not a party to this action. The account number, ${ACCOUNT}, appears on the wire confirmation attached as Exhibit B.`,
    n
  );
  n = paragraph(
    p,
    f.roman,
    '4.  Meridian did not deliver any housings by April 14, 2026. On April 21, 2026, I wrote to Meridian demanding delivery or the return of the deposit. Meridian did neither.',
    n
  );
  n = paragraph(
    p,
    f.roman,
    "5.  On November 4, 2026, Meridian's operations manager, Raymond T. Bexley, testified at deposition that Meridian never ordered the steel the housings required. A true and correct copy of the relevant page of his deposition transcript is attached as Exhibit A.",
    n
  );
  n = paragraph(
    p,
    f.roman,
    `6.  The guarantor's finances are not at issue. Her name and account number should be redacted from any public copy.`,
    n
  );
  n = paragraph(
    p,
    f.roman,
    '7.  As of the date of this declaration, Meridian has not returned any part of the deposit, and Ashford has not received a single housing.',
    n
  );
  n += 1;
  n = paragraph(
    p,
    f.roman,
    'I declare under penalty of perjury under the laws of the State of California that the foregoing is true and correct. Executed on December 8, 2026, at Sampleton, California.',
    n
  );
  p.drawText('______________________________', {
    x: 330,
    y: lineY(n + 2),
    size: 12,
    font: f.roman,
  });
  p.drawText('Dana Whitlock', { x: 330, y: lineY(n + 3), size: 12, font: f.roman });
  return p;
}

const SLIP_TEXT = {
  A: 'Excerpt from the deposition of Raymond T. Bexley, taken November 4, 2026 (page 47)',
  B: 'Wire transfer confirmation from Sallowmere Savings Bank dated March 3, 2026',
};

function slipSheet(pdf, f, letter) {
  const p = pdf.addPage([W, H]);
  centre(p, f.bold, `EXHIBIT ${letter}`, 28, 420, 0, W);
  centre(p, f.roman, SLIP_TEXT[letter], 12, 388, 0, W);
  centre(
    p,
    f.roman,
    `Ashford Holdings LLC v. Meridian Fabrication Corp., ${CASE_NO}`,
    10,
    72,
    0,
    W
  );
  centre(
    p,
    f.roman,
    'Declaration of Dana Whitlock in Support of Motion for Summary Adjudication',
    10,
    58,
    0,
    W
  );
  return p;
}

function transcriptPage(pdf, f) {
  const p = pdf.addPage([W, H]);
  const mono = f.mono;
  p.drawRectangle({
    x: 72,
    y: 90,
    width: 468,
    height: 630,
    borderWidth: 0.8,
    borderColor: rgb(0, 0, 0),
  });
  p.drawText('Page 47', { x: 470, y: 732, size: 11, font: mono });
  const rows = [
    'deposit came in, what did Meridian do with it?',
    '     A.   It went into the operating account.',
    '     Q.   Did Meridian use any of it to order the',
    'steel for the Ashford housings?',
    '     A.   No.  We had a credit hold with the mill',
    'at that point.  We never placed that order.',
    '     Q.   Did anyone at Meridian tell Ashford',
    'that?',
    '     A.   Not that I know of.',
    '     Q.   Section 4.2 of the supply agreement',
    'sets a delivery date of April 14, 2026.  Do',
    'you see that?',
    '     A.   I see it.',
    '     Q.   Was Meridian ever in a position to',
    'meet that date?',
    '     MR. OYELOWO:  Objection.  Calls for',
    'speculation.',
    '     THE WITNESS:  Without the steel, no.',
    'BY MS. KASTRUP:',
    '     Q.   Did Meridian return the deposit?',
    '     A.   Not to my knowledge.',
    '     Q.   Is there any document showing',
    'Meridian offered to return it?',
    '     A.   I have not seen one.',
    "     Q.   Thank you.  Let's mark the next one.",
  ];
  rows.forEach((row, i) => {
    const y = 690 - i * 24.4;
    const num = String(i + 1);
    p.drawText(num, { x: 100 - mono.widthOfTextAtSize(num, 11), y, size: 11, font: mono });
    p.drawText(row, { x: 112, y, size: 11, font: mono });
  });
  centre(p, mono, 'RAYMOND T. BEXLEY - NOVEMBER 4, 2026', 9, 70, 0, W);
  return p;
}

function wirePage(pdf, f) {
  const p = pdf.addPage([W, H]);
  p.drawText('SALLOWMERE SAVINGS BANK', { x: 72, y: 720, size: 16, font: f.sansBold });
  p.drawText('Wire Transfer Confirmation', { x: 72, y: 700, size: 11, font: f.sans });
  p.drawLine({
    start: { x: 72, y: 690 },
    end: { x: 540, y: 690 },
    thickness: 1,
    color: rgb(0.2, 0.2, 0.4),
  });
  const rows = [
    ['Confirmation number', 'WT-26-0303-88417'],
    ['Date sent', 'March 3, 2026, 10:42 a.m. PT'],
    ['Amount', '$180,000.00'],
    ['Originator', NONPARTY],
    ['Originator account', ACCOUNT],
    ['Beneficiary', 'Meridian Fabrication Corp.'],
    ['Beneficiary bank', 'Harrowgate Commercial Bank'],
    ['Reference', 'Ashford Holdings - deposit, supply agreement of 1/9/2026'],
    ['Status', 'Completed'],
  ];
  rows.forEach(([k, v], i) => {
    const y = 660 - i * 26;
    p.drawText(k, { x: 72, y, size: 11, font: f.sansBold });
    p.drawText(v, { x: 230, y, size: 11, font: f.sans });
  });
  p.drawText(
    'This confirmation is provided for your records. Keep it with your account statement.',
    {
      x: 72,
      y: 400,
      size: 9,
      font: f.sans,
      color: rgb(0.3, 0.3, 0.3),
    }
  );
  return p;
}

export async function makeDeclaration() {
  const pdf = await PDFDocument.create();
  const f = await fonts(pdf);
  captionPage(pdf, f);
  bodyPage(pdf, f);
  slipSheet(pdf, f, 'A');
  transcriptPage(pdf, f);
  slipSheet(pdf, f, 'B');
  wirePage(pdf, f);
  bookmarks(pdf, [
    { title: 'Declaration of Dana Whitlock', page: 1 },
    { title: 'Exhibit A - Bexley deposition, page 47', page: 3 },
    { title: 'Exhibit B - Wire confirmation', page: 5 },
  ]);
  pdf.setTitle('Declaration of Dana Whitlock ISO MSA');
  pdf.setAuthor('Kastrup & Vale LLP');
  pdf.setCreator('Fictional word processor');
  pdf.setProducer('Fictional PDF printer');
  return pdf;
}
