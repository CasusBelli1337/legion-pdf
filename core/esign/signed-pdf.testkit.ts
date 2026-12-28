/**
 * TEST SUPPORT ONLY — never imported by shipping code. Builds PDFs that carry
 * digital signatures the way a signing program lays them out: a signature
 * field, a signature dictionary with a /ByteRange that really describes the
 * file, and (for a certified document) the catalog's /Perms. The signature
 * bytes themselves are zeros: nothing in Legion PDF verifies a certificate.
 */

import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFDict, PDFPage, PDFRef } from 'pdf-lib';

export interface TestSignature {
  /** Omit for a signature that does not say who signed. */
  signer?: string;
  signedAt?: string;
  /** A certifying signature: DocMDP in /Reference and in the catalog's /Perms. */
  certify?: boolean;
  /** /FT and /V on a parent field, the box in /Kids. */
  inherited?: boolean;
  /** No picture: a zero-size box. */
  invisible?: boolean;
  /** A signature FIELD with no value: a "sign here" box. */
  unsigned?: boolean;
  timestamp?: boolean;
  /** Room left for the signature itself, in bytes (a real one needs a few thousand). */
  contentsBytes?: number;
}

export interface SignedPdfSpec {
  pages?: number;
  signatures: TestSignature[];
  /** Usage rights (/Perms /UR3) with no signature field behind them. */
  usageRights?: boolean;
}

const PLACEHOLDER = [0, 1111111111, 2222222222, 3333333333];
export const TEXT_FIELD_VALUE = 'Marisol Quintero';

function signatureValue(document: PDFDocument, spec: TestSignature): PDFRef {
  const { context } = document;
  const value = context.obj({
    Type: spec.timestamp === true ? 'DocTimeStamp' : 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: spec.timestamp === true ? 'ETSI.RFC3161' : 'adbe.pkcs7.detached',
    ByteRange: PLACEHOLDER,
    Contents: PDFHexString.of('00'.repeat(spec.contentsBytes ?? 64)),
    Reason: PDFString.of('I approve this document'),
  });
  if (spec.signer !== undefined) value.set(PDFName.of('Name'), PDFString.of(spec.signer));
  if (spec.signedAt !== undefined) value.set(PDFName.of('M'), PDFString.of(spec.signedAt));
  const ref = context.register(value);
  if (spec.certify === true) {
    const transform = { Type: 'SigRef', TransformMethod: 'DocMDP', TransformParams: { P: 2 } };
    value.set(PDFName.of('Reference'), context.obj([transform]));
    document.catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: ref }));
  }
  return ref;
}

/** The picture a signing program draws: a small form that says who signed. */
async function picture(document: PDFDocument, signer: string): Promise<PDFRef> {
  const font = await document.embedFont(StandardFonts.Helvetica);
  const text = `BT /F1 8 Tf 4 14 Td (Digitally signed by ${signer}) Tj ET`;
  const stream = document.context.stream(text, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 200, 40],
    Resources: { Font: { F1: font.ref } },
  });
  return document.context.register(stream);
}

async function addSignatureField(
  document: PDFDocument,
  page: PDFPage,
  spec: TestSignature,
  index: number
): Promise<PDFRef> {
  const { context } = document;
  const top = 700 - index * 60;
  const widget: PDFDict = context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    Rect: spec.invisible === true ? [0, 0, 0, 0] : [72, top - 40, 272, top],
    P: page.ref,
    F: 132,
  });
  if (spec.invisible !== true) {
    const appearance = await picture(document, spec.signer ?? 'the signer');
    widget.set(PDFName.of('AP'), context.obj({ N: appearance }));
  }
  const widgetRef = context.register(widget);
  page.node.addAnnot(widgetRef);
  const field = spec.inherited === true ? context.obj({ Kids: [widgetRef] }) : widget;
  field.set(PDFName.of('FT'), PDFName.of('Sig'));
  field.set(PDFName.of('T'), PDFString.of(`Signature${index + 1}`));
  if (spec.unsigned !== true) field.set(PDFName.of('V'), signatureValue(document, spec));
  if (spec.inherited !== true) return widgetRef;
  const fieldRef = context.register(field);
  widget.set(PDFName.of('Parent'), fieldRef);
  return fieldRef;
}

/**
 * Writes the real numbers into each placeholder /ByteRange, zero-padded to the
 * same width so no byte moves: the hole is the signature's own hex string.
 */
function fitByteRanges(bytes: Uint8Array): Uint8Array {
  const text = Buffer.from(bytes).toString('latin1');
  const placeholder = /\[\s*0\s+1111111111\s+2222222222\s+3333333333\s*\]/g;
  const patched = text.replace(placeholder, (match, offset: number) => {
    // pdf-lib writes a dictionary's keys in the order they were set: /Contents follows.
    const before = text.indexOf('<', text.indexOf('/Contents', offset));
    const close = text.indexOf('>', before) + 1;
    const pad = (value: number): string => String(value).padStart(10, '0');
    const fitted = `[ 0 ${pad(before)} ${pad(close)} ${pad(text.length - close)} ]`;
    return fitted.padEnd(match.length, ' ');
  });
  return new Uint8Array(Buffer.from(patched, 'latin1'));
}

/**
 * A document with a filled text field and the signatures asked for, written the
 * way a signer writes it: plain objects, so the signature dictionary is in the
 * open and its /ByteRange can describe the file.
 */
export async function buildSignedPdf(spec: SignedPdfSpec): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  for (let page = 0; page < (spec.pages ?? 2); page += 1) {
    const text = `Settlement agreement, page ${page + 1}`;
    document.addPage([612, 792]).drawText(text, { x: 72, y: 740, size: 12 });
  }
  const form = document.getForm();
  const client = form.createTextField('client_name');
  client.setText(TEXT_FIELD_VALUE);
  client.addToPage(document.getPage(0), { x: 72, y: 300, width: 200, height: 20 });

  const acroForm = form.acroForm;
  const signedPage = document.getPage(document.getPageCount() - 1);
  for (const [index, signature] of spec.signatures.entries()) {
    acroForm.addField(await addSignatureField(document, signedPage, signature, index));
  }
  if (spec.signatures.some((signature) => signature.unsigned !== true)) {
    acroForm.dict.set(PDFName.of('SigFlags'), document.context.obj(3));
  }
  if (spec.usageRights === true) {
    const rights = signatureValue(document, { signer: 'Reader extensions' });
    document.catalog.set(PDFName.of('Perms'), document.context.obj({ UR3: rights }));
  }
  return fitByteRanges(await document.save({ useObjectStreams: false }));
}
