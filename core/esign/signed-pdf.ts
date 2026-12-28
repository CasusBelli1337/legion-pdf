/**
 * Finds the digital signatures in a PDF: signature form fields that hold a
 * value. An empty signature field – a "sign here" box nobody has signed – is
 * not a signature, and neither is a picture of handwriting stamped on a page.
 *
 * Nothing here verifies a certificate. It reads what the file says about each
 * signature (/Name, /M, /Reason) and checks one mechanical fact: whether the
 * signed byte ranges still line up with the file.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { PdfSignature, PdfSignatureKind } from '@shared/signed-pdf';
import { loadPdf } from '../ops/pdf-io';

const name = (key: string): PDFName => PDFName.of(key);

/** A signed field as the remover needs it: the dictionaries to change. */
export interface SignedField {
  field: PDFDict;
  /** The signature dictionary itself (/V). */
  value: PDFDict;
  widgets: PDFDict[];
  info: PdfSignature;
}

export function dictAt(document: PDFDocument, object: PDFObject | undefined): PDFDict | null {
  const found = object === undefined ? undefined : document.context.lookup(object);
  return found instanceof PDFDict ? found : null;
}

function arrayAt(document: PDFDocument, object: PDFObject | undefined): PDFObject[] {
  const found = object === undefined ? undefined : document.context.lookup(object);
  return found instanceof PDFArray ? found.asArray() : [];
}

function nameAt(document: PDFDocument, object: PDFObject | undefined): string | null {
  const found = object === undefined ? undefined : document.context.lookup(object);
  return found instanceof PDFName ? found.decodeText() : null;
}

function textAt(document: PDFDocument, object: PDFObject | undefined): string | null {
  const found = object === undefined ? undefined : document.context.lookup(object);
  if (!(found instanceof PDFString) && !(found instanceof PDFHexString)) return null;
  const text = found.decodeText().trim();
  return text === '' ? null : text;
}

/** True for a dictionary that is a signature value: it names the bytes it signed. */
export function isSignatureValue(document: PDFDocument, dict: PDFDict): boolean {
  if (dict.has(name('ByteRange'))) return true;
  const type = nameAt(document, dict.get(name('Type')));
  return (type === 'Sig' || type === 'DocTimeStamp') && dict.has(name('Contents'));
}

/**
 * [0 b c d]: the signature covers the file from the start to b and from c for d
 * bytes, and the hole between is the hex signature itself. If that no longer
 * describes this file, the file was rewritten after it was signed.
 */
function rangeFits(document: PDFDocument, value: PDFDict, bytes: Uint8Array): boolean {
  const range = arrayAt(document, value.get(name('ByteRange'))).map((entry) =>
    entry instanceof PDFNumber ? entry.asNumber() : Number.NaN
  );
  if (range.length !== 4 || !range.every((entry) => Number.isInteger(entry))) return false;
  const [start, before, after, rest] = range as [number, number, number, number];
  const ordered = start === 0 && before > 0 && after > before && rest >= 0;
  if (!ordered || after + rest > bytes.byteLength) return false;
  return bytes[before] === 0x3c && bytes[after - 1] === 0x3e;
}

/** The transforms a signature applied: DocMDP certifies, FieldMDP locks fields. */
function transformsOf(document: PDFDocument, value: PDFDict): Set<string> {
  const methods = new Set<string>();
  for (const entry of arrayAt(document, value.get(name('Reference')))) {
    const method = nameAt(document, dictAt(document, entry)?.get(name('TransformMethod')));
    if (method !== null) methods.add(method);
  }
  return methods;
}

function kindOf(document: PDFDocument, value: PDFDict, certifying: boolean): PdfSignatureKind {
  const isTimestamp =
    nameAt(document, value.get(name('Type'))) === 'DocTimeStamp' ||
    nameAt(document, value.get(name('SubFilter'))) === 'ETSI.RFC3161';
  if (isTimestamp) return 'timestamp';
  return certifying ? 'certification' : 'signature';
}

/** The page (1-based) that shows one of these boxes with a real size, or null. */
function picturePage(document: PDFDocument, widgets: readonly PDFDict[]): number | null {
  const visible = new Set(
    widgets.filter((widget) => {
      const rect = arrayAt(document, widget.get(name('Rect'))).map((entry) =>
        entry instanceof PDFNumber ? entry.asNumber() : 0
      );
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = rect;
      return Math.abs(x2 - x1) > 0 && Math.abs(y2 - y1) > 0;
    })
  );
  if (visible.size === 0) return null;
  const pages = document.getPages();
  for (const [index, page] of pages.entries()) {
    const annots = arrayAt(document, page.node.get(name('Annots')));
    const shown = annots.some((annot) => {
      const dict = dictAt(document, annot);
      return dict !== null && visible.has(dict);
    });
    if (shown) return index + 1;
  }
  return null;
}

interface Walk {
  object: PDFObject;
  /** /FT and /V are inheritable, so each is carried down from the parent. */
  type: string | null;
  value: PDFObject | undefined;
  path: string[];
}

function widgetsOf(document: PDFDocument, field: PDFDict): PDFDict[] {
  const kids = arrayAt(document, field.get(name('Kids')))
    .map((kid) => dictAt(document, kid))
    .filter((kid): kid is PDFDict => kid !== null);
  return kids.length > 0 ? kids : [field];
}

function describeField(
  document: PDFDocument,
  bytes: Uint8Array,
  step: Walk,
  field: PDFDict,
  value: PDFDict
): SignedField {
  const perms = dictAt(document, document.catalog.get(name('Perms')));
  const certified = dictAt(document, perms?.get(name('DocMDP'))) === value;
  const transforms = transformsOf(document, value);
  const widgets = widgetsOf(document, field);
  const info: PdfSignature = {
    kind: kindOf(document, value, certified || transforms.has('DocMDP')),
    signer: textAt(document, value.get(name('Name'))),
    signedAt: textAt(document, value.get(name('M'))),
    reason: textAt(document, value.get(name('Reason'))),
    fieldName: step.path.length > 0 ? step.path.join('.') : null,
    page: picturePage(document, widgets),
    locksFields: transforms.has('FieldMDP') || field.has(name('Lock')),
    intact: rangeFits(document, value, bytes),
  };
  return { field, value, widgets, info };
}

/** This field as seen from its parent: its own /FT, /V and name, or the inherited ones. */
function enter(document: PDFDocument, step: Walk, field: PDFDict): Walk {
  const partial = textAt(document, field.get(name('T')));
  return {
    object: step.object,
    type: nameAt(document, field.get(name('FT'))) ?? step.type,
    value: field.get(name('V')) ?? step.value,
    path: partial === null ? step.path : [...step.path, partial],
  };
}

/** Kids that are fields in their own right (they have a name), not just boxes. */
function childFields(document: PDFDocument, field: PDFDict): PDFObject[] {
  const kids = arrayAt(document, field.get(name('Kids')));
  return kids.filter((kid) => dictAt(document, kid)?.has(name('T')) === true);
}

/** Every signature field with a value, in the order the form lists them. */
export function signedFields(document: PDFDocument, bytes: Uint8Array): SignedField[] {
  const form = dictAt(document, document.catalog.get(name('AcroForm')));
  const roots = arrayAt(document, form?.get(name('Fields')));
  const pending: Walk[] = roots
    .map((object) => ({ object, type: null, value: undefined, path: [] }))
    .reverse();
  const seen = new Set<PDFDict>();
  const found: SignedField[] = [];
  for (let step = pending.pop(); step !== undefined; step = pending.pop()) {
    const field = dictAt(document, step.object);
    if (field === null || seen.has(field)) continue;
    seen.add(field);
    const here = enter(document, step, field);
    const children = childFields(document, field);
    for (const kid of [...children].reverse()) pending.push({ ...here, object: kid });
    const value = children.length > 0 || here.type !== 'Sig' ? null : dictAt(document, here.value);
    if (value !== null) found.push(describeField(document, bytes, here, field, value));
  }
  return found;
}

/** True when the document carries signed usage rights (Reader-enabled forms). */
export function hasSignedPermissions(document: PDFDocument): boolean {
  return document.catalog.has(name('Perms'));
}

/** Indirect dictionaries that hold a signature value in /V, wherever they sit. */
export function strayValueHolders(document: PDFDocument): PDFDict[] {
  const holders: PDFDict[] = [];
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const value = dictAt(document, object.get(name('V')));
    if (value !== null && isSignatureValue(document, value)) holders.push(object);
  }
  return holders;
}

/** Signature dictionaries anywhere in the file, referenced by a field or not. */
export function signatureValueCount(document: PDFDocument): number {
  let count = 0;
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && isSignatureValue(document, object)) count += 1;
  }
  return count;
}

/** The digital signatures in these bytes. An empty list means not signed. */
export async function detectSignatures(bytes: Uint8Array): Promise<PdfSignature[]> {
  const document = await loadPdf(bytes, 'document');
  return signedFields(document, bytes).map((signed) => signed.info);
}
