/**
 * The file the render test draws from: a small document cut from the open
 * one, holding only the pages being judged. Each of them is there twice, side
 * by side – as it is, and with different drawing instructions (some text or a
 * picture taken out). Both copies share one set of fonts, pictures, boxes and
 * rotation, copied once, so the two pictures can differ only by what was
 * taken out.
 *
 * It is cut, not the whole document written out again, because a 600-page
 * production is 90 MB and the test draws a dozen pages at a time: writing,
 * storing and loading the whole file for every batch is what made the look
 * peak at 2.3 GB.
 *
 * What a copied page keeps is a short list (PAGE_KEYS). Everything else a page
 * can point at – article threads, the structure tree, a form field's parents –
 * leads back into the rest of the document and would drag it along; none of
 * it changes how the page's own content is drawn. Comments are copied without
 * their links to other pages and fields, so their appearances draw the same on
 * both copies. Layers keep their on/off state: the document's layer list is
 * copied with the same copier, so a page's layer names still mean the same
 * layers.
 *
 * The open document is only read.
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  type PDFObject,
  type PDFRef,
} from 'pdf-lib';

/** One page to draw twice: page `pageNumber` (1-based) as it is, and drawn from `content` instead. */
export interface SheetVariant {
  pageNumber: number;
  content: Uint8Array;
}

/** Where variant `index` (from 0) sits in the sheet: the page as it is, and the page drawn from `content`. */
export function sheetPages(index: number): { asIs: number; changed: number } {
  return { asIs: 2 * index + 1, changed: 2 * index + 2 };
}

/** What decides how a page's own content is drawn. `Contents` and `Annots` are set separately. */
const PAGE_KEYS = [
  ...['Resources', 'MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox'],
  ...['Rotate', 'UserUnit', 'Group'],
] as const;

/** What ties a comment to other pages and to the form: left behind, so a copy stays one page's worth. */
const ANNOTATION_LINKS = new Set([
  'P',
  'Parent',
  'Popup',
  'IRT',
  'Dest',
  'A',
  'AA',
  'StructParent',
]);

/** Raised when the pages cannot be cut out to draw them: the render test is then not run. */
export class SheetError extends Error {
  override name = 'SheetError';
}

interface Cutting {
  out: PDFDocument;
  copier: PDFObjectCopier;
  withComments: boolean;
}

function commentsOf(cutting: Cutting, source: PDFPageLeaf): PDFObject | undefined {
  const annots = source.lookup(PDFName.of('Annots'));
  if (!cutting.withComments || !(annots instanceof PDFArray)) return undefined;
  const { context } = cutting.out;
  const copies: PDFRef[] = [];
  for (let index = 0; index < annots.size(); index += 1) {
    const annotation = annots.lookup(index);
    if (!(annotation instanceof PDFDict)) continue;
    const copy = context.obj({});
    for (const [key, value] of annotation.entries()) {
      if (!ANNOTATION_LINKS.has(key.decodeText())) copy.set(key, cutting.copier.copy(value));
    }
    copies.push(context.register(copy));
  }
  return context.obj(copies);
}

/** The page's own dictionary entries, copied; the same objects serve both of its copies. */
function sharedEntries(cutting: Cutting, source: PDFPageLeaf): Map<PDFName, PDFObject> {
  const entries = new Map<PDFName, PDFObject>();
  for (const key of PAGE_KEYS) {
    const name = PDFName.of(key);
    const value = key === 'UserUnit' ? source.get(name) : source.getInheritableAttribute(name);
    if (value !== undefined) entries.set(name, cutting.copier.copy(value));
  }
  const comments = commentsOf(cutting, source);
  if (comments !== undefined) entries.set(PDFName.of('Annots'), comments);
  return entries;
}

function addPage(cutting: Cutting, entries: Map<PDFName, PDFObject>, contents: PDFObject): void {
  const { out } = cutting;
  const map = new Map<PDFName, PDFObject>(entries);
  map.set(PDFName.of('Type'), PDFName.of('Page'));
  map.set(PDFName.Contents, contents);
  const leaf = PDFPageLeaf.fromMapWithContext(map, out.context);
  out.addPage(PDFPage.of(leaf, out.context.register(leaf), out));
}

/** The page as it is; returns its shared entries for a second copy drawn differently. */
function addAsIs(
  cutting: Cutting,
  document: PDFDocument,
  pageNumber: number
): Map<PDFName, PDFObject> {
  const source = document.getPage(pageNumber - 1).node;
  const entries = sharedEntries(cutting, source);
  const own = source.get(PDFName.Contents);
  const { context } = cutting.out;
  addPage(cutting, entries, own === undefined ? context.obj([]) : cutting.copier.copy(own));
  return entries;
}

function addBoth(cutting: Cutting, document: PDFDocument, variant: SheetVariant): void {
  const entries = addAsIs(cutting, document, variant.pageNumber);
  const { context } = cutting.out;
  addPage(cutting, entries, context.register(context.stream(variant.content)));
}

async function cut(
  document: PDFDocument,
  withComments: boolean,
  fill: (cutting: Cutting) => void
): Promise<Uint8Array> {
  if (document.context.trailerInfo.Encrypt !== undefined) {
    throw new SheetError('The file is encrypted: its pages cannot be drawn to check them.');
  }
  try {
    const out = await PDFDocument.create({ updateMetadata: false });
    const cutting = {
      out,
      copier: PDFObjectCopier.for(document.context, out.context),
      withComments,
    };
    const layers = document.catalog.get(PDFName.of('OCProperties'));
    if (layers !== undefined)
      out.catalog.set(PDFName.of('OCProperties'), cutting.copier.copy(layers));
    fill(cutting);
    return await out.save({ useObjectStreams: false, updateFieldAppearances: false });
  } catch (error) {
    throw new SheetError(
      `The pages could not be cut out to draw them (${error instanceof Error ? error.message : String(error)}).`
    );
  }
}

/**
 * The given pages (1-based) as they are, one each, in the order given: for
 * comparing a document with itself after a change that is not confined to one
 * page's instructions (removing layers changes the file's layer list too).
 */
export function pagesSheet(
  document: PDFDocument,
  pageNumbers: readonly number[],
  withComments = false
): Promise<Uint8Array> {
  return cut(document, withComments, (cutting) => {
    for (const pageNumber of pageNumbers) addAsIs(cutting, document, pageNumber);
  });
}

/**
 * A document of two pages per variant (see `sheetPages`), as bytes.
 * `withComments` also draws each page's comments, stamps and form fields.
 */
export function sheetOf(
  document: PDFDocument,
  variants: readonly SheetVariant[],
  withComments = false
): Promise<Uint8Array> {
  return cut(document, withComments, (cutting) => {
    for (const variant of variants) addBoth(cutting, document, variant);
  });
}
