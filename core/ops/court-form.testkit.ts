/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * A three-page court form shaped like a Judicial Council form (FL-150 style):
 * one root field per form, a non-terminal field per page, caption groups under
 * those, and the answers at the leaves – `FORM-100[0].Page1[0].Caption[0].PartyName[0]`.
 * Text fields, a checkbox, a radio group, a combo box, a field whose boxes sit
 * on two pages, form-wide /DA and /DR, NeedAppearances and a calculation order.
 * Every party and answer is fictional.
 */

import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import type { PDFPage, PDFRef } from 'pdf-lib';

export const ROOT = 'FORM-100[0]';
const P1 = `${ROOT}.Page1[0]`;
const P2 = `${ROOT}.Page2[0]`;
const P3 = `${ROOT}.Page3[0]`;

/** Full field names, by the page their boxes are on. */
export const FIELDS = {
  partyName: `${P1}.Caption[0].PartyName[0]`,
  caseNumber: `${P1}.Caption[0].CaseNumber[0]`,
  married: `${P1}.Married[0]`,
  /** Boxes on pages 1 AND 3: the case number Judicial Council forms repeat. */
  shortTitle: `${ROOT}.ShortTitle[0]`,
  income: `${P2}.Income[0]`,
  subtotal: `${P2}.Subtotal[0]`,
  frequency: `${P2}.Frequency[0]`,
  county: `${P2}.County[0]`,
  total: `${P3}.Total[0]`,
  signer: `${P3}.SignerName[0]`,
} as const;

export const VALUES = {
  partyName: 'Jordan A. Whitfield',
  caseNumber: '26FL-LP0123',
  shortTitle: 'Whitfield v. Marlowe',
  income: '4200',
  subtotal: '4200',
  county: 'Alameda',
  frequency: 'Monthly',
  total: '4200',
  signer: 'Casey R. Marlowe',
} as const;

export const PAGE_ONE_FIELDS = [FIELDS.partyName, FIELDS.caseNumber, FIELDS.married];
export const PAGE_TWO_FIELDS = [FIELDS.income, FIELDS.subtotal, FIELDS.frequency, FIELDS.county];
export const PAGE_THREE_FIELDS = [FIELDS.total, FIELDS.signer];
export const FORM_DA = '/Helv 0 Tf 0 g';

function box(y: number, x = 72, width = 220) {
  return { x, y, width, height: 18 };
}

function pageOne(document: PDFDocument, page: PDFPage): void {
  const form = document.getForm();
  const name = form.createTextField(FIELDS.partyName);
  name.setText(VALUES.partyName);
  name.addToPage(page, box(700));
  const caseNumber = form.createTextField(FIELDS.caseNumber);
  caseNumber.setText(VALUES.caseNumber);
  caseNumber.addToPage(page, box(670));
  const married = form.createCheckBox(FIELDS.married);
  married.addToPage(page, { x: 72, y: 640, width: 14, height: 14 });
  married.check();
}

function pageTwo(document: PDFDocument, page: PDFPage): void {
  const form = document.getForm();
  const income = form.createTextField(FIELDS.income);
  income.setText(VALUES.income);
  income.addToPage(page, box(700));
  const subtotal = form.createTextField(FIELDS.subtotal);
  subtotal.setText(VALUES.subtotal);
  subtotal.addToPage(page, box(670));
  const frequency = form.createRadioGroup(FIELDS.frequency);
  frequency.addOptionToPage('Monthly', page, { x: 72, y: 640, width: 14, height: 14 });
  frequency.addOptionToPage('Weekly', page, { x: 120, y: 640, width: 14, height: 14 });
  frequency.select(VALUES.frequency);
  const county = form.createDropdown(FIELDS.county);
  county.addOptions(['Alameda', 'Santa Clara', 'San Mateo']);
  county.select(VALUES.county);
  county.addToPage(page, box(610, 72, 160));
}

function pageThree(document: PDFDocument, page: PDFPage): void {
  const form = document.getForm();
  const total = form.createTextField(FIELDS.total);
  total.setText(VALUES.total);
  total.addToPage(page, box(700));
  const signer = form.createTextField(FIELDS.signer);
  signer.setText(VALUES.signer);
  signer.addToPage(page, box(670));
}

/** Form-wide settings a Judicial Council form carries. */
function settleForm(document: PDFDocument, helv: PDFRef): void {
  const form = document.getForm();
  const acroForm = form.acroForm.dict;
  const fonts = PDFDict.withContext(document.context);
  fonts.set(PDFName.of('Helv'), helv);
  const resources = PDFDict.withContext(document.context);
  resources.set(PDFName.of('Font'), fonts);
  acroForm.set(PDFName.of('DR'), resources);
  acroForm.set(PDFName.of('DA'), PDFString.of(FORM_DA));
  acroForm.set(PDFName.of('NeedAppearances'), PDFBool.True);
  const order = PDFArray.withContext(document.context);
  for (const name of [FIELDS.subtotal, FIELDS.total]) order.push(form.getField(name).ref);
  acroForm.set(PDFName.of('CO'), order);
}

/**
 * The three-page form, filled in, as bytes. `withXfa` adds the XFA copy a
 * hybrid Judicial Council form carries (a stand-in packet, never read).
 */
export async function courtFormPdf(withXfa = false): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const helv = await document.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3].map(() => document.addPage([612, 792]));
  const [one, two, three] = pages as [PDFPage, PDFPage, PDFPage];
  pageOne(document, one);
  pageTwo(document, two);
  pageThree(document, three);
  const shortTitle = document.getForm().createTextField(FIELDS.shortTitle);
  shortTitle.setText(VALUES.shortTitle);
  shortTitle.addToPage(one, box(750, 300, 200));
  shortTitle.addToPage(three, box(750, 300, 200));
  settleForm(document, helv.ref);
  const bytes = await document.save({ updateFieldAppearances: true });
  return withXfa ? addXfa(bytes) : bytes;
}

/** Added after the save: pdf-lib's own form handling throws an XFA copy away. */
async function addXfa(bytes: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const form = document.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
  const packet = document.context.stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"/>');
  form.set(PDFName.of('XFA'), document.context.register(packet));
  return document.save();
}

/** A one-page document with no form at all. */
export async function plainPdf(pages = 1): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  for (let index = 0; index < pages; index += 1) document.addPage([612, 792]);
  return document.save();
}
