/**
 * Files that hang on a page or a part of one ("associated files", /AF), and on
 * marked words in its text (a file specification among the page's named
 * properties). Copying a page follows what the page refers to, so such a file
 * went along, whole, while the receipt said it had been left behind.
 *
 * A paperclip a reader can see on the page is a note, not this: it stays with
 * its page (scrub-comments.ts).
 */

import { PDFArray, PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';

const ASSOCIATED = PDFName.of('AF');
const PROPERTIES = PDFName.of('Properties');
const EMBEDDED = PDFName.of('EF');

/** By the document they were unhooked from, so that its receipt still counts them. */
const unhooked = new WeakMap<PDFDocument, Set<PDFObject>>();

export function unhookedFrom(document: PDFDocument): ReadonlySet<PDFObject> {
  return unhooked.get(document) ?? new Set();
}

function isFile(object: PDFObject | undefined): boolean {
  return object instanceof PDFDict && object.has(EMBEDDED);
}

/** The entry's files as they are referred to: one, or a list of them. */
function filesAt(dict: PDFDict, key: PDFName): PDFObject[] {
  const value = dict.lookup(key);
  const listed = value instanceof PDFArray ? value.asArray() : [dict.get(key)];
  return listed.filter(
    (file): file is PDFObject => file !== undefined && isFile(dict.context.lookup(file))
  );
}

function unhookFrom(dict: PDFDict, files: Set<PDFObject>): void {
  for (const file of filesAt(dict, ASSOCIATED)) files.add(file);
  dict.delete(ASSOCIATED);
  const named = dict.lookup(PROPERTIES);
  if (!(named instanceof PDFDict)) return;
  for (const key of named.keys()) {
    const marked = filesAt(named, key);
    if (marked.length === 0) continue;
    for (const file of marked) files.add(file);
    named.delete(key);
  }
}

/** The dictionaries written out inside `object`; what it only refers to is reached by itself. */
function* dictsIn(object: PDFObject): Generator<PDFDict> {
  const pending = [object];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (next instanceof PDFArray) pending.push(...next.asArray());
    const dict = next instanceof PDFStream ? next.dict : next;
    if (!(dict instanceof PDFDict)) continue;
    yield dict;
    pending.push(...dict.values());
  }
}

/** Call on a source document before pages are copied out of it; the copy is then without them. */
export function unhookAssociatedFiles(source: PDFDocument): void {
  const files = unhooked.get(source) ?? new Set<PDFObject>();
  unhooked.set(source, files);
  for (const [, object] of source.context.enumerateIndirectObjects()) {
    for (const dict of dictsIn(object)) unhookFrom(dict, files);
  }
}
