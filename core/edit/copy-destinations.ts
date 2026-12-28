/**
 * Renaming a named destination. A destination is a place in the document filed
 * under a name, and links, bookmarks and go-to actions reach it by that name,
 * so the name changes everywhere at once: in the catalog's old /Dests list, in
 * the /Dests name tree (kept sorted, as the format requires), and in every
 * /Dest and go-to /D that names it. A link that worked before still works.
 */

import { PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import {
  flattenNameTree,
  forEachUsedDict,
  nameAt,
  textOf,
  treeEntries,
  type TreeEntry,
} from '../ops/scrub-items-trees';

function nameTree(document: PDFDocument): PDFDict | undefined {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  return names?.lookupMaybe(PDFName.of('Dests'), PDFDict);
}

/** Every destination name in the document. */
export function destinationNames(document: PDFDocument): Set<string> {
  const legacy = document.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  return new Set([
    ...(legacy?.keys() ?? []).map((key) => key.decodeText()),
    ...treeEntries(nameTree(document), 'Names').map((entry) => entry.name),
  ]);
}

/** `wanted`, or `wanted-2`, `wanted-3` … whichever no other destination has. */
export function freeName(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${wanted}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A name written the way the format can sort it: plain bytes when it is ASCII. */
function nameString(name: string): PDFString | PDFHexString {
  return /^[\x20-\x7e]*$/.test(name) ? PDFString.of(name) : PDFHexString.fromText(name);
}

function keyBytes(entry: TreeEntry): Uint8Array {
  const key = entry.key;
  return key instanceof PDFString || key instanceof PDFHexString ? key.asBytes() : new Uint8Array();
}

function byKeyBytes(first: TreeEntry, second: TreeEntry): number {
  const a = keyBytes(first);
  const b = keyBytes(second);
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

function renameInTree(document: PDFDocument, from: string, to: string): void {
  const tree = nameTree(document);
  const entries = treeEntries(tree, 'Names');
  if (tree === undefined || !entries.some((entry) => entry.name === from)) return;
  const renamed = entries.map((entry) =>
    entry.name === from ? { ...entry, key: nameString(to), name: to } : entry
  );
  flattenNameTree(document.context, tree, [...renamed].sort(byKeyBytes));
}

function renameInLegacy(document: PDFDocument, from: string, to: string): void {
  const legacy = document.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const value = legacy?.get(PDFName.of(from));
  if (legacy === undefined || value === undefined) return;
  legacy.delete(PDFName.of(from));
  legacy.set(PDFName.of(to), value);
}

/** The same kind of object the old reference was, now saying `to`. */
function sameKind(old: PDFObject, to: string): PDFObject {
  return old instanceof PDFName ? PDFName.of(to) : nameString(to);
}

function renameReferences(document: PDFDocument, from: string, to: string): void {
  forEachUsedDict(document.context, (dict) => {
    const dest = dict.get(PDFName.of('Dest'));
    if (dest !== undefined && textOf(dest) === from)
      dict.set(PDFName.of('Dest'), sameKind(dest, to));
    if (nameAt(dict, 'S') !== 'GoTo') return;
    const target = dict.get(PDFName.of('D'));
    if (target !== undefined && textOf(target) === from)
      dict.set(PDFName.of('D'), sameKind(target, to));
  });
}

/** Renames destination `from` to `to` wherever it is filed and wherever it is named. */
export function renameDestination(document: PDFDocument, from: string, to: string): void {
  renameInLegacy(document, from, to);
  renameInTree(document, from, to);
  renameReferences(document, from, to);
}
