/**
 * Which pages the viewer must not hand to pdf.js: the pages that draw from a
 * part unpacking past MAX_UNPACKED_STREAM_BYTES (drawn-size.ts says which parts).
 * The doc store asks once per version of a document, and the renderer shows a
 * sentence in place of each such page while the rest open and scroll.
 *
 * Two steps, so an ordinary file pays for the first only: find the parts that
 * are too large among all of the file's streams (none, nearly always), and only
 * then work out which pages reach them, by following references backwards from
 * each part until a page is met. Backwards, so a link on page 1 to page 5 never
 * makes page 1 answer for page 5's content: the walk stops at the first page.
 *
 * A part can also be too large because of a picture written into drawing
 * instructions (inline-images.ts), which only unpacking the instructions shows.
 * That is the one cost every file pays: measured at about 0.15 s for 2,000
 * pages of dense text (90 MB of instructions), next to under 0.01 s without it.
 */

import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { MAX_UNPACKED_STREAM_BYTES } from '@shared/size-limits';
import { drawingInstructions, unpacksPastLimit } from './drawn-size';
import { inlinePicturesPastLimit } from './inline-images';

/** Keys that point back up the tree (a page's /Parent, an annotation's /P), never at what it draws. */
const BACK_LINKS = new Set([PDFName.of('Parent'), PDFName.of('P')]);
const RESOURCES = PDFName.of('Resources');
const PAGE_TREE = new Set(['Page', 'Pages']);

type Referrers = Map<PDFRef, PDFRef[]>;

/** Every reference inside `root`, through dictionaries, arrays and stream dictionaries. */
function refsIn(root: PDFObject | undefined): PDFRef[] {
  const found: PDFRef[] = [];
  const pending: PDFObject[] = root === undefined ? [] : [root];
  for (let object = pending.pop(); object !== undefined; object = pending.pop()) {
    if (object instanceof PDFRef) found.push(object);
    else if (object instanceof PDFStream) pending.push(object.dict);
    else if (object instanceof PDFArray) for (const item of object.asArray()) pending.push(item);
    else if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) if (!BACK_LINKS.has(key)) pending.push(value);
    }
  }
  return found;
}

function link(referrers: Referrers, child: PDFRef, parent: PDFRef): void {
  const known = referrers.get(child);
  if (known === undefined) referrers.set(child, [parent]);
  else known.push(parent);
}

/** For each object, the objects that refer to it; a page also owns the resources it inherits. */
function referrersOf(document: PDFDocument): Referrers {
  const referrers: Referrers = new Map();
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    for (const child of refsIn(object)) link(referrers, child, ref);
  }
  for (const page of document.getPages()) {
    if (page.node.get(RESOURCES) !== undefined) continue;
    for (const child of refsIn(page.node.getInheritableAttribute(RESOURCES))) {
      link(referrers, child, page.ref);
    }
  }
  return referrers;
}

function isPageTree(context: PDFContext, ref: PDFRef): boolean {
  const object = context.lookup(ref);
  const dict = object instanceof PDFDict ? object : undefined;
  const type = dict?.lookup(PDFName.of('Type'));
  return type instanceof PDFName && PAGE_TREE.has(type.decodeText());
}

/** The 1-based pages that reach any of `parts`, walking references backwards. */
function pagesReaching(document: PDFDocument, parts: ReadonlySet<PDFRef>): number[] {
  const pageOf = new Map(document.getPages().map((page, index) => [page.ref, index + 1]));
  const referrers = referrersOf(document);
  const seen = new Set<PDFRef>(parts);
  const pending = [...parts];
  const pages = new Set<number>();
  for (let ref = pending.pop(); ref !== undefined; ref = pending.pop()) {
    const page = pageOf.get(ref);
    if (page !== undefined) pages.add(page);
    if (page !== undefined || isPageTree(document.context, ref)) continue;
    for (const parent of referrers.get(ref) ?? []) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      pending.push(parent);
    }
  }
  return [...pages].sort((a, b) => a - b);
}

function nameIn(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

/** The streams a dictionary names under `key`: one, an array of them, or a dictionary of them. */
function streamsUnder(dict: PDFDict, key: string, into: Set<PDFRef>): void {
  const value = dict.get(PDFName.of(key));
  const held = dict.context.lookup(value);
  const entries =
    held instanceof PDFArray ? held.asArray() : held instanceof PDFDict ? [...held.values()] : [];
  for (const entry of [value, ...entries]) if (entry instanceof PDFRef) into.add(entry);
}

/** Where a dictionary says pdf.js reads drawing instructions: a page's, a Type 3 font's, an appearance. */
function noteInstructions(dict: PDFDict, into: Set<PDFRef>): void {
  if (nameIn(dict, 'Type') === 'Page') streamsUnder(dict, 'Contents', into);
  if (nameIn(dict, 'Subtype') === 'Type3') streamsUnder(dict, 'CharProcs', into);
  const appearance = dict.lookup(PDFName.of('AP'));
  if (appearance instanceof PDFDict) {
    for (const look of ['N', 'R', 'D']) streamsUnder(appearance, look, into);
  }
}

/** A form or a tiling pattern: a stream that is drawing instructions by its own say-so. */
function drawsItself(object: PDFObject): boolean {
  if (!(object instanceof PDFStream)) return false;
  return (
    nameIn(object.dict, 'Subtype') === 'Form' ||
    object.dict.get(PDFName.of('PatternType')) !== undefined
  );
}

/**
 * Every stream pdf.js reads drawing instructions from – page contents, forms,
 * tiling patterns, Type 3 glyphs, annotation appearances – found in one pass
 * over the file's objects and the dictionaries written inside them. A name
 * that leads to something else (an array, a dictionary) is harmless here: only
 * streams are read.
 */
function instructionStreams(document: PDFDocument): Set<PDFRef> {
  const found = new Set<PDFRef>();
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    if (drawsItself(object)) found.add(ref);
    for (const dict of dictsWithin(object)) noteInstructions(dict, found);
  }
  return found;
}

/** `root` and every dictionary written inside it (a stream's too), without following references. */
function dictsWithin(root: PDFObject): PDFDict[] {
  const dicts: PDFDict[] = [];
  const pending: PDFObject[] = [root];
  for (let object = pending.pop(); object !== undefined; object = pending.pop()) {
    if (object instanceof PDFStream) pending.push(object.dict);
    else if (object instanceof PDFDict) {
      dicts.push(object);
      pending.push(...object.values());
    } else if (object instanceof PDFArray) pending.push(...object.asArray());
  }
  return dicts;
}

/** A stream of drawing instructions holding a picture written into it that unpacks past `limit`. */
function holdsLargeInlinePicture(object: PDFObject | undefined, limit: number): boolean {
  if (!(object instanceof PDFRawStream)) return false;
  const instructions = drawingInstructions(object, limit);
  return instructions !== null && inlinePicturesPastLimit(instructions, limit);
}

/** The 1-based pages that draw from a part unpacking past `limit`; usually none. */
export function pagesTooLargeToDraw(
  document: PDFDocument,
  limit: number = MAX_UNPACKED_STREAM_BYTES
): number[] {
  const parts = new Set<PDFRef>();
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && unpacksPastLimit(object, limit)) parts.add(ref);
  }
  for (const ref of instructionStreams(document)) {
    if (!parts.has(ref) && holdsLargeInlinePicture(document.context.lookup(ref), limit)) {
      parts.add(ref);
    }
  }
  return parts.size === 0 ? [] : pagesReaching(document, parts);
}
