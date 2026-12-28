/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * What a form looks like from the outside after an operation: read once with
 * pdf-lib (the writer fill-form.ts uses) and once with pdf.js (what the viewer's
 * Fill Forms tool reads through getFieldObjects), so a test can say "the
 * attorney can still fill this", not only "the objects are there".
 */

import {
  PDFArray,
  PDFBool,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFRadioGroup,
  PDFRef,
  PDFString,
  PDFTextField,
} from 'pdf-lib';
import type { PDFField } from 'pdf-lib';

export interface FieldFact {
  value: string | boolean | undefined;
  /** 1-based pages that show one of the field's boxes, in box order. */
  pages: number[];
}

export interface FormFacts {
  hasForm: boolean;
  da: string | undefined;
  /** Font names in the form's default resources. */
  drFonts: string[];
  needAppearances: boolean;
  /** Full names of the calculation order, in order. */
  calculationOrder: string[];
  fields: Map<string, FieldFact>;
  hasXfa: boolean;
}

function valueOf(field: PDFField): string | boolean | undefined {
  if (field instanceof PDFTextField) return field.getText();
  if (field instanceof PDFCheckBox) return field.isChecked();
  if (field instanceof PDFRadioGroup) return field.getSelected();
  if (field instanceof PDFDropdown) return field.getSelected()[0];
  return undefined;
}

function annotationPages(document: PDFDocument): Map<string, number> {
  const pages = new Map<string, number>();
  document.getPages().forEach((page, index) => {
    for (const entry of page.node.Annots()?.asArray() ?? []) {
      if (entry instanceof PDFRef) pages.set(entry.tag, index + 1);
    }
  });
  return pages;
}

function fieldFacts(document: PDFDocument): Map<string, FieldFact> {
  const onPage = annotationPages(document);
  const facts = new Map<string, FieldFact>();
  for (const field of document.getForm().getFields()) {
    const pages = field.acroField.getWidgets().map((widget) => {
      const ref = document.context.getObjectRef(widget.dict);
      return ref === undefined ? 0 : (onPage.get(ref.tag) ?? 0);
    });
    facts.set(field.getName(), { value: valueOf(field), pages });
  }
  return facts;
}

function fullName(document: PDFDocument, ref: PDFRef): string {
  const parts: string[] = [];
  let node = document.context.lookup(ref);
  while (node instanceof PDFDict) {
    const title = node.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString);
    if (title !== undefined) parts.unshift(title.decodeText());
    node = node.lookup(PDFName.of('Parent'));
  }
  return parts.join('.');
}

function formSettings(document: PDFDocument, acroForm: PDFDict) {
  const fonts = acroForm
    .lookupMaybe(PDFName.of('DR'), PDFDict)
    ?.lookupMaybe(PDFName.of('Font'), PDFDict);
  const order = acroForm.lookupMaybe(PDFName.of('CO'), PDFArray)?.asArray() ?? [];
  return {
    da: acroForm.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)?.decodeText(),
    drFonts: fonts?.keys().map((key) => key.decodeText()) ?? [],
    needAppearances: acroForm.lookupMaybe(PDFName.of('NeedAppearances'), PDFBool) === PDFBool.True,
    calculationOrder: order.flatMap((entry) =>
      entry instanceof PDFRef ? [fullName(document, entry)] : []
    ),
    hasXfa: acroForm.has(PDFName.of('XFA')),
  };
}

export async function formFacts(bytes: Uint8Array): Promise<FormFacts> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const acroForm = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (acroForm === undefined) {
    return {
      hasForm: false,
      da: undefined,
      drFonts: [],
      needAppearances: false,
      calculationOrder: [],
      fields: new Map(),
      hasXfa: false,
    };
  }
  // Settings first: pdf-lib's getForm() (inside fieldFacts) throws the XFA away.
  const settings = formSettings(document, acroForm);
  return { hasForm: true, ...settings, fields: fieldFacts(document) };
}

interface PdfJsField {
  value?: unknown;
  page?: number;
  type?: string;
}

interface PdfJsModule {
  getDocument(parameters: { data: Uint8Array; isEvalSupported?: boolean }): {
    promise: Promise<{ getFieldObjects(): Promise<Record<string, PdfJsField[]> | null> }>;
    destroy(): Promise<void>;
  };
}

/** Field name → the value pdf.js reads and the 1-based pages of its boxes. */
export async function pdfjsFields(bytes: Uint8Array): Promise<Map<string, FieldFact>> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const objects = (await (await task.promise).getFieldObjects()) ?? {};
    const fields = new Map<string, FieldFact>();
    for (const [name, entries] of Object.entries(objects)) {
      const boxes = entries.filter((entry) => entry.type !== undefined && entry.type !== '');
      if (boxes.length === 0) continue;
      const value = boxes.find((entry) => entry.value !== undefined)?.value;
      fields.set(name, {
        value: typeof value === 'string' || typeof value === 'boolean' ? value : undefined,
        pages: boxes.map((entry) => (entry.page ?? -1) + 1),
      });
    }
    return fields;
  } finally {
    await task.destroy();
  }
}
