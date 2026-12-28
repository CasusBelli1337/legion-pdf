/**
 * The lists a PDF keeps in trees – name trees (named destinations) and number
 * trees (page labels) – read defensively, plus a walk over every dictionary
 * the document still uses. Shared by the document-structure lines of "Remove
 * hidden information" (scrub-structure-items.ts).
 *
 * Every walk is depth-capped and cycle-safe: these files come from strangers,
 * and a tree whose /Kids point back at themselves must not hang the app.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFStream, PDFString } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';

const MAX_TREE_DEPTH = 32;

/** The text of a name or a string, or null for anything else. */
export function textOf(object: PDFObject | undefined): string | null {
  if (object instanceof PDFName) return object.decodeText();
  if (object instanceof PDFString || object instanceof PDFHexString) return object.decodeText();
  return null;
}

/**
 * A name-valued entry as text, or undefined. Never throws: the same key holds
 * a name in one kind of dictionary and an array in another (/S is a name in an
 * action, an array in a portfolio's sort order), and pdf-lib's typed lookup
 * throws on the mismatch.
 */
export function nameAt(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

export interface TreeEntry {
  /** The key exactly as stored, so a rewritten tree keeps its bytes and its order. */
  key: PDFObject;
  /** The key as text (a number tree's key as its digits). */
  name: string;
  /** The value as stored: often a reference, kept that way. */
  value: PDFObject;
}

function leafEntries(node: PDFDict, field: 'Names' | 'Nums', into: TreeEntry[]): void {
  const pairs = node.lookupMaybe(PDFName.of(field), PDFArray);
  for (let index = 0; pairs !== undefined && index + 1 < pairs.size(); index += 2) {
    const key = pairs.lookup(index);
    if (key === undefined) continue;
    const name = field === 'Nums' ? key.toString() : textOf(key);
    if (name !== null) into.push({ key, name, value: pairs.get(index + 1) });
  }
}

/**
 * Every leaf entry of a name tree (`Names`) or number tree (`Nums`), in the
 * tree's own order – which is the sorted order the format requires.
 */
export function treeEntries(root: PDFDict | undefined, field: 'Names' | 'Nums'): TreeEntry[] {
  const found: TreeEntry[] = [];
  const seen = new Set<PDFDict>();
  const visit = (node: PDFDict | undefined, depth: number): void => {
    if (node === undefined || seen.has(node) || depth > MAX_TREE_DEPTH) return;
    seen.add(node);
    leafEntries(node, field, found);
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    for (let index = 0; kids !== undefined && index < kids.size(); index += 1) {
      visit(kids.lookupMaybe(index, PDFDict), depth + 1);
    }
  };
  visit(root, 0);
  return found;
}

/**
 * Makes `root` a one-node name tree holding exactly `entries`. The old
 * intermediate nodes are unhooked, not edited: their /Limits would otherwise
 * still name keys that are gone, and the save drops what nothing reaches.
 */
export function flattenNameTree(
  context: PDFContext,
  root: PDFDict,
  entries: readonly TreeEntry[]
): void {
  const names = PDFArray.withContext(context);
  for (const entry of entries) {
    names.push(entry.key);
    names.push(entry.value);
  }
  root.set(PDFName.of('Names'), names);
  root.delete(PDFName.of('Kids'));
  root.delete(PDFName.of('Limits'));
}

/** Children of one object, as the reachability walk sees them. */
function childrenOf(object: PDFObject): PDFObject[] {
  if (object instanceof PDFStream) return object.dict.values();
  if (object instanceof PDFDict) return object.values();
  if (object instanceof PDFArray) return object.asArray();
  return [];
}

/**
 * Calls `visit` once for every dictionary (stream dictionaries included) that
 * can be reached from the trailer – the exact set a save keeps.
 */
export function forEachUsedDict(context: PDFContext, visit: (dict: PDFDict) => void): void {
  const { Root, Info } = context.trailerInfo;
  const pending = [Root, Info].filter((entry): entry is PDFObject => entry !== undefined);
  const seen = new Set<PDFObject>();
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const object = next instanceof PDFRef ? context.lookup(next) : next;
    if (object === undefined || seen.has(object)) continue;
    seen.add(object);
    if (object instanceof PDFStream) visit(object.dict);
    else if (object instanceof PDFDict) visit(object);
    pending.push(...childrenOf(object));
  }
}

/** page reference tag ("12 0 R") → 1-based page number. */
export function pageNumbersByRef(document: PDFDocument): Map<string, number> {
  const numbers = new Map<string, number>();
  document.getPages().forEach((page, index) => numbers.set(page.ref.tag, index + 1));
  return numbers;
}
