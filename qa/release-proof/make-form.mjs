// A FICTIONAL fillable court form laid out like a Judicial Council form: the
// boxed attorney and court blocks, the parties and case-number boxes, numbered
// items with check boxes, and a ruled footer. Its AcroForm text fields and
// check boxes are filled in, as the form arrives from the other side. The two
// terms the proof redacts are in the printed short title AND in field values.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const BLACK = rgb(0, 0, 0);
const DATE = new Date('2026-09-22T18:00:00Z');

/** The ruled boxes: x, y, width, height. */
const BOXES = [
  [36, 640, 360, 116],
  [396, 640, 180, 116],
  [36, 604, 360, 36],
  [396, 604, 180, 36],
  [36, 574, 540, 30],
];

/** The small printed captions: text, x, y. */
const CAPTIONS = [
  ['ATTORNEY OR PARTY WITHOUT ATTORNEY (Name, State Bar number, and address):', 40, 747],
  ['TELEPHONE NO.:', 40, 700],
  ['ATTORNEY FOR (Name):', 40, 684],
  ['SUPERIOR COURT OF CALIFORNIA, COUNTY OF', 40, 668],
  ['STREET ADDRESS:', 40, 652],
  ['FOR COURT USE ONLY', 452, 747],
  ['PLAINTIFF/PETITIONER:', 40, 630],
  ['DEFENDANT/RESPONDENT:', 40, 613],
  ['CASE NUMBER:', 400, 630],
  ['(SIGNATURE OF DECLARANT)', 392, 262],
  ['Fictional form for the Legion PDF release proof', 36, 48],
  ['XX-000 [Rev. January 1, 2026]', 36, 39],
  ['Page 1 of 1', 536, 44],
];

/** The body text of the numbered items: text, x, y. */
const ITEM_TEXT = [
  ['1.  I am', 40, 536],
  ['the attorney for', 96, 536],
  ['a party to this action.', 184, 536],
  ['2.  The nonparty whose records are sought is (name):', 40, 510],
  ['     Account number:', 40, 490],
  ['3.  Notice was given by', 40, 464],
  ['mail', 160, 464],
  ['personal delivery', 204, 464],
  ['not given (explain in item 4).', 304, 464],
  ['4.  Facts supporting this declaration:', 40, 438],
  [
    'I declare under penalty of perjury under the laws of the State of California that the foregoing is true and correct.',
    40,
    306,
  ],
  ['Date:', 40, 276],
];

/** The check boxes: field name, ticked, x, y. */
const CHECKS = [
  ['item1.attorney', true, 82, 534],
  ['item1.party', false, 170, 534],
  ['item3.mail', true, 146, 462],
  ['item3.personal', false, 190, 462],
  ['item3.none', false, 290, 462],
];

/** The filled text fields: field name, value, x, y, width, height. */
function textFields({ name, account }) {
  const facts = `Notice of the subpoena for the records of account ${account} was mailed to Dana ${name} at her last known address on September 3, 2026. No objection has been received.`;
  return [
    ['attorney.name', 'Priya N. Vanterpool (SBN 999041)', 40, 728, 350, 14],
    [
      'attorney.firm',
      'Vanterpool & Ashe LLP, 100 Fictional Way, Suite 300, San Jose, CA 95126',
      40,
      712,
      350,
      14,
    ],
    ['attorney.phone', '(408) 555-0142', 104, 696, 110, 13],
    ['attorney.for', 'Plaintiff Margaret Okonkwo-Reyes', 124, 680, 266, 13],
    ['court.county', 'Santa Clara', 196, 664, 194, 13],
    ['court.street', '200 Invented Avenue, San Jose, CA 95113', 108, 648, 282, 13],
    ['party.plaintiff', 'Margaret Okonkwo-Reyes', 130, 625, 260, 13],
    ['party.defendant', 'Halverson Dynamics, Inc.', 136, 608, 254, 13],
    ['case.number', '26CV-LP0412', 400, 610, 170, 14],
    ['item2.holder', `Dana ${name}`, 270, 506, 300, 14],
    ['item2.account', account, 136, 486, 180, 14],
    ['item4.facts', facts, 52, 330, 518, 100],
    ['sign.date', 'September 22, 2026', 66, 272, 120, 14],
  ];
}

function drawPrinted(page, fonts, { name, account }) {
  for (const [x, y, width, height] of BOXES) {
    page.drawRectangle({ x, y, width, height, borderColor: BLACK, borderWidth: 0.75 });
  }
  for (const [text, x, y] of CAPTIONS) page.drawText(text, { x, y, size: 6.5, font: fonts.plain });
  for (const [text, x, y] of ITEM_TEXT) page.drawText(text, { x, y, size: 9, font: fonts.plain });
  const bold = (text, x, y, size) => page.drawText(text, { x, y, size, font: fonts.bold });
  bold('DECLARATION REGARDING NOTICE TO NONPARTY ACCOUNT HOLDER', 110, 585, 10.5);
  bold('DECLARATION REGARDING NOTICE', 240, 44, 9);
  // Typed onto the form itself by the filer, so it is page text, not a field.
  const title = `Short title: Okonkwo-Reyes v. Halverson – records of Dana ${name}, account ${account}`;
  page.drawText(title, { x: 40, y: 562, size: 7, font: fonts.plain });
  page.drawLine({ start: { x: 320, y: 272 }, end: { x: 570, y: 272 }, thickness: 0.75 });
  page.drawLine({ start: { x: 36, y: 60 }, end: { x: 576, y: 60 }, thickness: 0.75 });
}

function addFields(form, page, terms) {
  for (const [name, value, x, y, width, height] of textFields(terms)) {
    const field = form.createTextField(name);
    if (height > 20) field.enableMultiline();
    field.setText(value);
    const tint = rgb(0.93, 0.95, 1);
    field.addToPage(page, { x, y, width, height, borderWidth: 0, backgroundColor: tint });
  }
  for (const [name, ticked, x, y] of CHECKS) {
    const box = form.createCheckBox(name);
    box.addToPage(page, { x, y, width: 10, height: 10, borderWidth: 0.75, borderColor: BLACK });
    if (ticked) box.check();
  }
}

/** The filled form's bytes. `name` and `account` are the terms the proof redacts. */
export async function formPdf(terms) {
  const pdf = await PDFDocument.create();
  const fonts = {
    plain: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const page = pdf.addPage([612, 792]);
  const form = pdf.getForm();
  drawPrinted(page, fonts, terms);
  addFields(form, page, terms);
  form.updateFieldAppearances(fonts.plain);
  pdf.setTitle('XX-000 Declaration regarding notice (filled)');
  pdf.setAuthor('Priya N. Vanterpool');
  pdf.setCreator('Fictional forms workflow');
  pdf.setProducer('Fictional forms workflow 4.2');
  pdf.setCreationDate(DATE);
  pdf.setModificationDate(DATE);
  return pdf.save();
}
