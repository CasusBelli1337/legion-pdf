/**
 * Three document-level lists that hold words nobody sees on a page: the
 * bookmarks (their titles), the page labels (a prefix such as "Draft-" or
 * "Privileged-"), and the search index Acrobat can embed in a file (every word
 * of the document as it stood when the index was built – a deleted paragraph
 * included, until the index is rebuilt).
 *
 * Each one is unhooked from the catalog; the save drops what nothing reaches
 * any more (scrub-reachable.ts).
 */

import { PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import { unlinkEverywhere } from './scrub-reachable';
import { treeEntries } from './scrub-items-trees';

/** Runaway guard: a malformed outline must not hang the app. */
const MAX_ITEMS = 20_000;

/** Every outline item, through /First (children) and /Next (siblings). */
function outlineItems(document: PDFDocument): PDFRef[] {
  const root = document.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const first = root?.get(PDFName.of('First'));
  const found: PDFRef[] = [];
  const seen = new Set<string>();
  const pending: PDFObject[] = first === undefined ? [] : [first];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (!(next instanceof PDFRef) || seen.has(next.tag) || found.length >= MAX_ITEMS) continue;
    seen.add(next.tag);
    found.push(next);
    const item = document.context.lookupMaybe(next, PDFDict);
    for (const key of ['Next', 'First']) {
      const child = item?.get(PDFName.of(key));
      if (child !== undefined) pending.push(child);
    }
  }
  return found;
}

export function bookmarkCount(document: PDFDocument): number {
  return outlineItems(document).length;
}

/**
 * Removes the whole outline and returns how many bookmarks went. Every
 * reference to an item is cut, not just the catalog's, so nothing that still
 * points at one can keep its title in the file.
 */
export function removeBookmarks(document: PDFDocument): number {
  const items = outlineItems(document);
  const key = PDFName.of('Outlines');
  const root = document.catalog.get(key);
  document.catalog.delete(key);
  // "Open with the bookmarks panel showing" means nothing without bookmarks.
  const mode = document.catalog.lookupMaybe(PDFName.of('PageMode'), PDFName);
  if (mode?.decodeText() === 'UseOutlines') document.catalog.delete(PDFName.of('PageMode'));
  unlinkEverywhere(document.context, root instanceof PDFRef ? [...items, root] : items);
  return items.length;
}

function pageLabelTree(document: PDFDocument): PDFDict | undefined {
  return document.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict);
}

/** How many page-label ranges the file defines ("i–iv", "Exhibit A-1" …). */
export function pageLabelCount(document: PDFDocument): number {
  return treeEntries(pageLabelTree(document), 'Nums').length;
}

/** Removes every page label; readers fall back to plain page numbers. */
export function removePageLabels(document: PDFDocument): number {
  const count = pageLabelCount(document);
  document.catalog.delete(PDFName.of('PageLabels'));
  return count;
}

/**
 * Acrobat's embedded search index (Index > Manage embedded index). It is
 * stored as the /SearchIndex entry of the catalog's /PieceInfo (application
 * data) dictionary – the location pikepdf's `remove_search_index` documents
 * and removes. Only that entry goes; other applications' private data in the
 * same dictionary is left to the metadata step, which decides about it.
 */
export function removeSearchIndex(document: PDFDocument): number {
  const pieceInfo = document.catalog.lookupMaybe(PDFName.of('PieceInfo'), PDFDict);
  const key = PDFName.of('SearchIndex');
  if (pieceInfo?.has(key) !== true) return 0;
  pieceInfo.delete(key);
  if (pieceInfo.keys().length === 0) document.catalog.delete(PDFName.of('PieceInfo'));
  return 1;
}
