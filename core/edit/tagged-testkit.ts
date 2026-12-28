/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * Tagged PDFs built to order: content streams the test writes by hand (so the
 * marked content is exactly the shape under test), a structure tree described
 * as nested specs, and the parent tree a real writer files it under — flat
 * (Word) or split into `/Kids` with `/Limits` (Acrobat). Plus the two readers
 * the leak tests need: one string off one element, and a search of every byte
 * of a saved file, inflated streams included, for words that must be gone.
 */

import { inflateSync } from 'node:zlib';
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import type { PDFContext, PDFObject, PDFPage, PDFRef, PDFArray } from 'pdf-lib';

/** Marked content on another page of the same element: written as an `/MCR` dictionary. */
export interface ContentRef {
  mcid: number;
  page: number;
}

export interface ElementSpec {
  /** Written as the element's `/T`, so a test can find it again in the saved file. */
  id: string;
  type: string;
  /** 1-based page the element's bare MCID kids are on. */
  page?: number;
  kids?: (number | ContentRef | ElementSpec)[];
  actualText?: string;
  alt?: string;
  expansion?: string;
}

export interface PropertyListSpec {
  mcid?: number;
  actualText?: string;
  alt?: string;
}

export interface TaggedPageSpec {
  /** The page's content stream, verbatim; Helvetica is `/F1`. */
  content: string;
  /** Property lists the content names (`/Span /MC0 BDC`). */
  properties?: Record<string, PropertyListSpec>;
}

export interface TaggedSpec {
  pages: TaggedPageSpec[];
  tree: ElementSpec[];
  /** How the parent tree is filed; 'none' leaves it out, as a damaged file would. */
  parentTree?: 'flat' | 'kids' | 'none';
}

interface Build {
  context: PDFContext;
  pages: PDFPage[];
  /** Per page, the element that owns each marked-content id. */
  rows: Map<number, PDFRef>[];
}

const isElementSpec = (kid: number | ContentRef | ElementSpec): kid is ElementSpec =>
  typeof kid === 'object' && 'id' in kid;

function setTexts(element: PDFDict, spec: ElementSpec): void {
  // Both spellings a real file uses: UTF-16 in hex (Acrobat) and a plain literal (Word).
  if (spec.actualText !== undefined) {
    element.set(PDFName.of('ActualText'), PDFHexString.fromText(spec.actualText));
  }
  if (spec.alt !== undefined) element.set(PDFName.of('Alt'), PDFString.of(spec.alt));
  if (spec.expansion !== undefined) element.set(PDFName.of('E'), PDFString.of(spec.expansion));
}

function kidOf(
  build: Build,
  spec: ElementSpec,
  kid: number | ContentRef | ElementSpec,
  self: PDFRef
): PDFObject {
  if (isElementSpec(kid)) return addElement(build, kid, self);
  const pageIndex = (typeof kid === 'number' ? (spec.page ?? 1) : kid.page) - 1;
  const mcid = typeof kid === 'number' ? kid : kid.mcid;
  build.rows[pageIndex]?.set(mcid, self);
  if (typeof kid === 'number') return PDFNumber.of(kid);
  const page = build.pages[pageIndex];
  if (page === undefined) throw new Error(`The fixture has no page ${kid.page}.`);
  return build.context.obj({ Type: 'MCR', Pg: page.ref, MCID: kid.mcid });
}

function addElement(build: Build, spec: ElementSpec, parent: PDFRef): PDFRef {
  const { context } = build;
  const self = context.nextRef();
  const element = context.obj({ Type: 'StructElem', S: spec.type, P: parent });
  element.set(PDFName.of('T'), PDFString.of(spec.id));
  const page = build.pages[(spec.page ?? 1) - 1];
  if (page !== undefined) element.set(PDFName.of('Pg'), page.ref);
  setTexts(element, spec);
  const kids = (spec.kids ?? []).map((kid) => kidOf(build, spec, kid, self));
  // A lone id is written bare (`/K 0`), as Acrobat does; anything else as an array.
  const [only] = kids;
  const bare = kids.length === 1 && only instanceof PDFNumber;
  element.set(PDFName.of('K'), bare ? only : context.obj(kids));
  context.assign(self, element);
  return self;
}

function rowOf(context: PDFContext, owners: Map<number, PDFRef>): PDFArray {
  const size = owners.size === 0 ? 0 : Math.max(...owners.keys()) + 1;
  return context.obj(Array.from({ length: size }, (_unused, mcid) => owners.get(mcid) ?? PDFNull));
}

function parentTreeOf(build: Build, shape: 'flat' | 'kids'): PDFDict {
  const { context } = build;
  const rows = build.rows.map((owners) => context.register(rowOf(context, owners)));
  if (shape === 'flat') return context.obj({ Nums: rows.flatMap((row, index) => [index, row]) });
  const leaves = rows.map((row, index) =>
    context.register(context.obj({ Limits: [index, index], Nums: [index, row] }))
  );
  return context.obj({ Kids: leaves });
}

function propertyLists(context: PDFContext, lists: Record<string, PropertyListSpec>): PDFDict {
  const held = PDFDict.withContext(context);
  for (const [name, spec] of Object.entries(lists)) {
    const list = PDFDict.withContext(context);
    if (spec.mcid !== undefined) list.set(PDFName.of('MCID'), PDFNumber.of(spec.mcid));
    if (spec.actualText !== undefined) {
      list.set(PDFName.of('ActualText'), PDFString.of(spec.actualText));
    }
    if (spec.alt !== undefined) list.set(PDFName.of('Alt'), PDFString.of(spec.alt));
    held.set(PDFName.of(name), context.register(list));
  }
  return held;
}

function addPage(
  document: PDFDocument,
  font: PDFRef,
  spec: TaggedPageSpec,
  index: number
): PDFPage {
  const { context } = document;
  const page = document.addPage([400, 400]);
  const resources = context.obj({ Font: { F1: font } });
  if (spec.properties !== undefined) {
    resources.set(PDFName.of('Properties'), propertyLists(context, spec.properties));
  }
  page.node.set(PDFName.Resources, resources);
  page.node.set(PDFName.Contents, context.register(context.stream(spec.content)));
  page.node.set(PDFName.of('StructParents'), PDFNumber.of(index));
  return page;
}

/** A tagged document: the pages as written, and the structure tree filed over them. */
export async function makeTaggedPdf(spec: TaggedSpec): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = (await document.embedFont(StandardFonts.Helvetica)).ref;
  const { context } = document;
  const pages = spec.pages.map((page, index) => addPage(document, font, page, index));
  const build: Build = { context, pages, rows: pages.map(() => new Map<number, PDFRef>()) };
  const rootRef = context.nextRef();
  const kids = spec.tree.map((element) => addElement(build, element, rootRef));
  const root = context.obj({ Type: 'StructTreeRoot', K: kids });
  const shape = spec.parentTree ?? 'flat';
  if (shape !== 'none') {
    root.set(PDFName.of('ParentTree'), context.register(parentTreeOf(build, shape)));
  }
  context.assign(rootRef, root);
  document.catalog.set(PDFName.of('StructTreeRoot'), rootRef);
  document.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));
  return document.save();
}

/** One line of text in a marked-content sequence of its own. */
export function taggedLine(open: string, text: string, y: number, x = 60): string {
  return `${open} BDC\nBT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET\nEMC`;
}

function decoded(value: PDFObject | undefined): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/**
 * What the element a fixture called `id` says under `key` in a saved file;
 * undefined when the element carries no such string.
 */
export async function elementText(
  bytes: Uint8Array,
  id: string,
  key: 'ActualText' | 'Alt' | 'E'
): Promise<string | undefined> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (decoded(object.lookup(PDFName.of('T'))) !== id) continue;
    return decoded(object.lookup(PDFName.of(key)));
  }
  throw new Error(`The saved file has no structure element called "${id}".`);
}

function inflated(file: Buffer): string {
  const text = file.toString('latin1');
  const parts: string[] = [];
  for (const match of text.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) continue;
    try {
      parts.push(inflateSync(file.subarray(start, end)).toString('latin1'));
    } catch {
      // Not a deflated stream: its bytes are already in the raw text.
    }
  }
  return parts.join('\n');
}

/**
 * Whether `words` can be read anywhere in the saved file: in its raw bytes or
 * in any inflated stream (object streams included), as plain characters, as
 * UTF-16, or as either of those spelled in hex.
 */
export function fileHolds(bytes: Uint8Array, words: string): boolean {
  const file = Buffer.from(bytes);
  const haystack = `${file.toString('latin1')}\n${inflated(file)}`;
  const wide = Buffer.from(words, 'utf16le').swap16();
  const needles = [words, wide.toString('latin1')];
  const hexes = [Buffer.from(words, 'latin1').toString('hex'), wide.toString('hex')];
  const squeezed = haystack.replace(/\s+/g, '').toLowerCase();
  return (
    needles.some((needle) => haystack.includes(needle)) ||
    hexes.some((hex) => squeezed.includes(hex))
  );
}
