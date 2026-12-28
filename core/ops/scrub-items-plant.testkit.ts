/**
 * TEST SUPPORT ONLY – fixtures for the document-structure lines of "Remove
 * hidden information": pages drawn from exact instructions, a tagged
 * structure tree, fonts whose program carries a marker, and reusable graphics.
 * Every document is saved and re-loaded before a test sees it, so its streams
 * are the raw, parsed kind a real file brings.
 */

import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import type { PDFPage, PDFRef } from 'pdf-lib';
import { makeRawTextPdf } from '@core/edit/edit-testkit';

const LOAD = { updateMetadata: false } as const;

/** One 400 x 400 page whose content stream is exactly `content`, Helvetica as /F1. */
export async function rawPage(content: string): Promise<PDFDocument> {
  return PDFDocument.load(await makeRawTextPdf(content), LOAD);
}

/** Saved with pdf-lib's own writer (no sweep) and loaded again. */
export async function reloaded(document: PDFDocument): Promise<PDFDocument> {
  return PDFDocument.load(await document.save(), LOAD);
}

/** A TrueType font whose embedded program is a stream holding `marker`. */
export function fakeFont(document: PDFDocument, marker: string): PDFRef {
  const { context } = document;
  const program = context.register(context.stream(`FONTPROGRAM ${marker} END`, {}));
  const descriptor = context.register(
    context.obj({
      Type: 'FontDescriptor',
      FontName: 'AAAAAA+Fictional',
      Flags: 32,
      FontBBox: [0, -200, 1000, 800],
      ItalicAngle: 0,
      Ascent: 800,
      Descent: -200,
      CapHeight: 700,
      StemV: 80,
      FontFile2: program,
    })
  );
  return context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: 'AAAAAA+Fictional',
      FirstChar: 32,
      LastChar: 32,
      Widths: [250],
      FontDescriptor: descriptor,
    })
  );
}

/** A font list of name → font. */
export function fontList(document: PDFDocument, fonts: Record<string, PDFRef>): PDFDict {
  const list = PDFDict.withContext(document.context);
  for (const [name, ref] of Object.entries(fonts)) list.set(PDFName.of(name), ref);
  return list;
}

/** Replaces a page's drawing instructions with one stream. */
export function setContent(page: PDFPage, content: string): void {
  const { context } = page.doc;
  page.node.set(PDFName.Contents, context.register(context.stream(content, {})));
}

/** A blank document with `count` pages, each drawing `content`. */
export async function pages(
  count: number,
  content: (index: number) => string
): Promise<PDFDocument> {
  const document = await PDFDocument.create({ updateMetadata: false });
  for (let index = 0; index < count; index += 1) {
    setContent(document.addPage([400, 400]), content(index));
  }
  return document;
}

/** A form XObject drawing `content`; `resources` undefined means it borrows its caller's. */
export function formXObject(document: PDFDocument, content: string, resources?: PDFDict): PDFRef {
  const { context } = document;
  const dict: Record<string, unknown> = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 50] };
  if (resources !== undefined) dict['Resources'] = resources;
  return context.register(context.stream(content, dict as never));
}

/** Lists a graphic under `name` in a page's own resources. */
export function placeForm(page: PDFPage, name: string, form: PDFRef): void {
  const resources = page.node.Resources();
  const xobjects = PDFDict.withContext(page.doc.context);
  xobjects.set(PDFName.of(name), form);
  resources?.set(PDFName.XObject, xobjects);
}

/** A structure tree whose top-level kids are `elements`, each filed with /P = the root. */
export function tagged(document: PDFDocument, elements: Record<string, unknown>[]): PDFRef[] {
  const { context } = document;
  const rootRef = context.nextRef();
  const refs = elements.map((element) =>
    context.register(context.obj({ Type: 'StructElem', P: rootRef, ...element } as never))
  );
  context.assign(rootRef, context.obj({ Type: 'StructTreeRoot', K: refs }));
  document.catalog.set(PDFName.of('StructTreeRoot'), rootRef);
  document.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));
  return refs;
}

/** A link annotation on `page` with the given entries. */
export function link(page: PDFPage, entries: Record<string, unknown>): PDFRef {
  const { context } = page.doc;
  const ref = context.register(
    context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 60, 30], ...entries } as never)
  );
  page.node.addAnnot(ref);
  return ref;
}
