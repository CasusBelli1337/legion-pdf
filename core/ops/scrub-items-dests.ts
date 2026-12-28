/**
 * Named destinations nothing uses. A named destination is a place in the
 * document filed under a name – and the names are written by whoever built
 * the file ("Draft_settlement_terms", "Smith_privileged_note"), then left
 * behind when the link or bookmark that used them is deleted.
 *
 * "Used" means named by something still in the document: a link's or
 * bookmark's /Dest, or a go-to action's /D anywhere (open action, chained
 * actions, form buttons). Go-to actions into OTHER files (GoToR, GoToE) name
 * places in those files and are not counted. A name only another document or
 * a web address could use ("file.pdf#nameddest=…") cannot be seen from here;
 * Acrobat's "remove unreferenced named destinations" makes the same call.
 *
 * Run after bookmarks and outward links are removed: what they named then
 * becomes unused too.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { flattenNameTree, forEachUsedDict, nameAt, textOf, treeEntries } from './scrub-items-trees';

/** Every name a destination is reached by. */
function namesInUse(document: PDFDocument): Set<string> {
  const used = new Set<string>();
  const add = (text: string | null): void => {
    if (text !== null) used.add(text);
  };
  forEachUsedDict(document.context, (dict) => {
    if (dict.has(PDFName.of('Dest'))) add(textOf(dict.lookup(PDFName.of('Dest'))));
    if (nameAt(dict, 'S') === 'GoTo') add(textOf(dict.lookup(PDFName.of('D'))));
  });
  return used;
}

/** The PDF 1.1 list: catalog /Dests, a dictionary keyed by name. */
function legacyList(document: PDFDocument): PDFDict | undefined {
  return document.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
}

function nameDictionary(document: PDFDocument): PDFDict | undefined {
  return document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
}

/** The PDF 1.2+ list: the /Dests name tree under catalog /Names. */
function nameTree(document: PDFDocument): PDFDict | undefined {
  return nameDictionary(document)?.lookupMaybe(PDFName.of('Dests'), PDFDict);
}

function unusedLegacyKeys(document: PDFDocument, used: ReadonlySet<string>): PDFName[] {
  const keys = legacyList(document)?.keys() ?? [];
  return keys.filter((key) => !used.has(key.decodeText()));
}

/** How many named destinations nothing in the document uses. */
export function unusedDestinations(document: PDFDocument): number {
  const used = namesInUse(document);
  const unusedInTree = treeEntries(nameTree(document), 'Names').filter(
    (entry) => !used.has(entry.name)
  );
  return unusedLegacyKeys(document, used).length + unusedInTree.length;
}

function pruneLegacy(document: PDFDocument, used: ReadonlySet<string>): number {
  const list = legacyList(document);
  const unused = unusedLegacyKeys(document, used);
  for (const key of unused) list?.delete(key);
  if (list !== undefined && list.keys().length === 0) {
    document.catalog.delete(PDFName.of('Dests'));
  }
  return unused.length;
}

function pruneTree(document: PDFDocument, used: ReadonlySet<string>): number {
  const tree = nameTree(document);
  const entries = treeEntries(tree, 'Names');
  const kept = entries.filter((entry) => used.has(entry.name));
  const removed = entries.length - kept.length;
  if (tree === undefined || removed === 0) return 0;
  if (kept.length > 0) {
    flattenNameTree(document.context, tree, kept);
    return removed;
  }
  const names = nameDictionary(document);
  names?.delete(PDFName.of('Dests'));
  if (names !== undefined && names.keys().length === 0) {
    document.catalog.delete(PDFName.of('Names'));
  }
  return removed;
}

/** Removes every named destination nothing uses; the used ones keep working. */
export function removeUnusedDestinations(document: PDFDocument): number {
  const used = namesInUse(document);
  return pruneLegacy(document, used) + pruneTree(document, used);
}
