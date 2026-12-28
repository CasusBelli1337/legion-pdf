/**
 * Kept pages copied into a new file the way delete, extract and split do it
 * (core/ops/rebuild.ts): stamp the source pages, copyPages, add them, settle
 * the stowaway pages. Each test runs that real leak, then the cut, then the
 * real save, so what it searches is exactly what the attorney would send.
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFObjectCopier,
  PDFPage,
  PDFString,
} from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';
import { createPdf, savePdf } from './pdf-io';
import { cutOrphanAnnotations, type AnnotationCut } from './scrub-annots';
import { settleStowawayPages, tagSourcePages } from './scrub-pages';

/**
 * Catalog entries a rebuild may carry over beside the pages (a form, a
 * structure tree). copyPages never does; a rebuild that wants forms to keep
 * working would, through the SAME copier so fields are not duplicated.
 */
export type Carried = 'AcroForm' | 'StructTreeRoot';

export type ThreePages = readonly [PDFPage, PDFPage, PDFPage];

/** Plants one case into a three-page document. */
export type Planter = (document: PDFDocument, pages: ThreePages) => void;

/** A three-page source document, built by `plant` and saved the way pdf-lib saves. */
export async function threePages(...planters: readonly Planter[]): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const pages: ThreePages = [
    document.addPage([300, 300]),
    document.addPage([300, 300]),
    document.addPage([300, 300]),
  ];
  for (const plant of planters) plant(document, pages);
  return document.save();
}

function copyCarrying(
  source: PDFDocument,
  rebuilt: PDFDocument,
  pages: readonly number[],
  carry: readonly Carried[]
): void {
  const copier = PDFObjectCopier.for(source.context, rebuilt.context);
  const sourcePages = source.getPages();
  for (const number of pages) {
    const sourcePage = sourcePages[number - 1];
    if (sourcePage === undefined) throw new Error(`test fixture: no page ${number}`);
    const node = copier.copy(sourcePage.node);
    rebuilt.addPage(PDFPage.of(node, rebuilt.context.register(node), rebuilt));
  }
  for (const key of carry) {
    const entry = source.catalog.get(PDFName.of(key));
    if (entry !== undefined) rebuilt.catalog.set(PDFName.of(key), copier.copy(entry));
  }
}

/** The rebuilt document, before anything is cut. */
export async function rebuildKeeping(
  bytes: Uint8Array,
  pages: readonly number[],
  carry: readonly Carried[] = []
): Promise<PDFDocument> {
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const rebuilt = await createPdf();
  tagSourcePages(source);
  if (carry.length === 0) {
    const copied = await rebuilt.copyPages(
      source,
      pages.map((page) => page - 1)
    );
    copied.forEach((page) => rebuilt.addPage(page));
  } else {
    copyCarrying(source, rebuilt, pages, carry);
  }
  settleStowawayPages(rebuilt);
  return rebuilt;
}

export interface KeptResult {
  bytes: Uint8Array;
  cut: AnnotationCut;
}

/** Keep `pages`, cut what belonged to the others, save for real. */
export async function keepPages(
  bytes: Uint8Array,
  pages: readonly number[],
  carry: readonly Carried[] = []
): Promise<KeptResult> {
  const document = await rebuildKeeping(bytes, pages, carry);
  const cut = cutOrphanAnnotations(document);
  return { bytes: await savePdf(document), cut };
}

/** The same rebuild without the cut: proves a fixture really leaks. */
export async function keepPagesUncut(
  bytes: Uint8Array,
  pages: readonly number[],
  carry: readonly Carried[] = []
): Promise<Uint8Array> {
  return savePdf(await rebuildKeeping(bytes, pages, carry));
}

/** The saved file, reopened. */
export function reopen(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** The annotation dicts page `number` (1-based) lists. */
export function annotsOf(document: PDFDocument, number: number): PDFDict[] {
  const annots = document.getPage(number - 1).node.Annots();
  return (annots?.asArray() ?? [])
    .map((entry) => document.context.lookup(entry))
    .filter((entry): entry is PDFDict => entry instanceof PDFDict);
}

/** The first annotation page `number` lists, failing the test loudly when there is none. */
export function firstAnnot(document: PDFDocument, number: number): PDFDict {
  const [first] = annotsOf(document, number);
  if (first === undefined) throw new Error(`test: page ${number} lists no annotation`);
  return first;
}

/** A text or name entry as plain text, for assertions. */
export function textAt(document: PDFDocument, dict: PDFDict, key: string): string | undefined {
  const value = entry(document, dict, key);
  const readable = value instanceof PDFString || value instanceof PDFHexString;
  if (readable || value instanceof PDFName) return value.decodeText();
  return undefined;
}

/** An entry looked up through any references, for assertions. */
export function entry(document: PDFDocument, dict: PDFDict, key: string): PDFObject | undefined {
  return document.context.lookup(dict.get(PDFName.of(key)));
}

/** A dict entry, failing the test loudly when it is not one. */
export function dictAt(document: PDFDocument, dict: PDFDict, key: string): PDFDict {
  const value = entry(document, dict, key);
  if (!(value instanceof PDFDict)) throw new Error(`test: /${key} is not a dictionary`);
  return value;
}

/** An array entry's size, or undefined when there is none. */
export function sizeAt(document: PDFDocument, dict: PDFDict, key: string): number | undefined {
  const value = entry(document, dict, key);
  return value instanceof PDFArray ? value.size() : undefined;
}
