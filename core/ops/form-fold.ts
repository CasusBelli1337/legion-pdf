/**
 * A copied form joins the result's form (core/ops/form-carry.ts copies it).
 *
 * Fields with the same full name ARE one field and share one answer, so two
 * copies of a form in one file would fill each other in. A later file's
 * top-level field whose name is already taken is renamed "<name>_<n>", n being
 * the file's place in the list – the suffix form tools commonly use, and one
 * that keeps the name usable in form-data exports and scripts. Renaming the
 * top-level field is enough: every full name below it starts with it.
 *
 * A hybrid form's XFA copy is not carried: it describes the whole original
 * form, and readers that prefer it would show fields and values these pages no
 * longer have. A later form's own default font moves onto its top-level
 * fields when it differs from the result's.
 */

import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject, PDFRef } from 'pdf-lib';

const ACRO_FORM = PDFName.of('AcroForm');
const FIELDS = PDFName.of('Fields');
const ORDER = PDFName.of('CO');
const TITLE = PDFName.of('T');
const DA = PDFName.of('DA');

/** A source's form, already copied into the target's objects. */
export interface CopiedForm {
  fields: PDFRef[];
  order: PDFRef[];
  settings: Map<string, PDFObject>;
}

function textOf(value: PDFObject | undefined): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

function formOf(target: PDFDocument): PDFDict {
  const existing = target.catalog.lookupMaybe(ACRO_FORM, PDFDict);
  if (existing !== undefined) return existing;
  const form = target.context.obj({ Fields: [] });
  target.catalog.set(ACRO_FORM, target.context.register(form));
  return form;
}

function arrayOf(context: PDFContext, form: PDFDict, key: PDFName): PDFArray {
  const existing = form.lookupMaybe(key, PDFArray);
  if (existing !== undefined) return existing;
  const array = context.obj([]);
  form.set(key, array);
  return array;
}

function freeName(name: string, fileNumber: number, taken: ReadonlySet<string>): string {
  let number = fileNumber;
  while (taken.has(`${name}_${number}`)) number += 1;
  return `${name}_${number}`;
}

function rootNames(context: PDFContext, fields: PDFArray): Set<string> {
  const names = new Set<string>();
  for (const entry of fields.asArray()) {
    const field = context.lookup(entry);
    const name = field instanceof PDFDict ? textOf(field.lookup(TITLE)) : undefined;
    if (name !== undefined) names.add(name);
  }
  return names;
}

/**
 * Lists the copied top-level fields in the target's form, renaming each whose
 * name the target already uses. Returns the renamed ones.
 */
function listFields(
  context: PDFContext,
  fields: PDFArray,
  copied: CopiedForm,
  file: number
): PDFRef[] {
  const taken = rootNames(context, fields);
  const renames = new Map<string, string>();
  const renamed: PDFRef[] = [];
  for (const ref of copied.fields) {
    const root = context.lookup(ref);
    const name = root instanceof PDFDict ? textOf(root.lookup(TITLE)) : undefined;
    if (root instanceof PDFDict && name !== undefined && taken.has(name)) {
      const fresh = renames.get(name) ?? freeName(name, file, taken);
      renames.set(name, fresh);
      taken.add(fresh);
      root.set(TITLE, PDFHexString.fromText(fresh));
      renamed.push(ref);
    }
    fields.push(ref);
  }
  return renamed;
}

function mergeResources(context: PDFContext, form: PDFDict, incoming: PDFObject): void {
  const existing = form.lookupMaybe(PDFName.of('DR'), PDFDict);
  const added = context.lookup(incoming);
  if (existing === undefined || !(added instanceof PDFDict)) {
    form.set(PDFName.of('DR'), incoming);
    return;
  }
  for (const [kind, value] of added.entries()) {
    const into = existing.lookupMaybe(kind, PDFDict);
    const from = context.lookup(value);
    if (into === undefined) existing.set(kind, value);
    else if (from instanceof PDFDict) {
      for (const [name, entry] of from.entries()) if (!into.has(name)) into.set(name, entry);
    }
  }
}

/** A later form's own default appearance moves onto its top-level fields, where it is inherited. */
function keepAppearance(context: PDFContext, form: PDFDict, copied: CopiedForm): void {
  const incoming = copied.settings.get('DA');
  if (incoming === undefined) return;
  const current = textOf(form.lookup(DA));
  if (current === undefined) {
    form.set(DA, incoming);
    return;
  }
  if (current === textOf(context.lookup(incoming))) return;
  for (const ref of copied.fields) {
    const root = context.lookup(ref);
    if (root instanceof PDFDict && !root.has(DA)) root.set(DA, incoming);
  }
}

function foldSettings(context: PDFContext, form: PDFDict, copied: CopiedForm): void {
  keepAppearance(context, form, copied);
  const resources = copied.settings.get('DR');
  if (resources !== undefined) mergeResources(context, form, resources);
  if (context.lookup(copied.settings.get('NeedAppearances')) === PDFBool.True) {
    form.set(PDFName.of('NeedAppearances'), PDFBool.True);
  }
  const flags = context.lookup(copied.settings.get('SigFlags'));
  if (flags instanceof PDFNumber) {
    const current = form.lookupMaybe(PDFName.of('SigFlags'), PDFNumber)?.asNumber() ?? 0;
    form.set(PDFName.of('SigFlags'), PDFNumber.of(current | flags.asNumber()));
  }
  const quadding = copied.settings.get('Q');
  if (quadding !== undefined && !form.has(PDFName.of('Q'))) form.set(PDFName.of('Q'), quadding);
}

/**
 * Folds a copied form into the target's (creating it when the target has
 * none). Returns the top-level fields that were renamed.
 */
export function foldForm(target: PDFDocument, copied: CopiedForm, fileNumber: number): PDFRef[] {
  const { context } = target;
  const form = formOf(target);
  form.delete(PDFName.of('XFA'));
  const renamed = listFields(context, arrayOf(context, form, FIELDS), copied, fileNumber);
  if (copied.order.length > 0) {
    const order = arrayOf(context, form, ORDER);
    for (const ref of copied.order) order.push(ref);
  }
  foldSettings(context, form, copied);
  return renamed;
}
