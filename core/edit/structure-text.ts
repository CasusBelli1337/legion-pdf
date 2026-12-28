/**
 * Taking the old words out of a tagged PDF's structure tree.
 *
 * A structure element can restate its content in words of its own:
 * `/ActualText` (what the content reads as), `/Alt` (a description) and `/E`
 * (an abbreviation spelled out). A screen reader, a text export and a forensic
 * tool all read them. When the glyphs an element owns are rewritten or removed,
 * those strings still say the old sentence, so they go with it — on the element
 * that owns the marked content, and on every element above it.
 *
 * Owners are found two ways and both are used: the page's `/StructParents`
 * entry in the parent tree (the short way), and a walk of the whole tree
 * reading each element's `/K` (the way that still works when the parent tree
 * is missing or wrong). A string is rewritten to the new words only where it
 * said exactly the old ones; anything else is removed. A missing accessibility
 * string is a small loss, a surviving old sentence is a leak.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject, PDFPage } from 'pdf-lib';
import { REPLACEMENT_KEYS } from './marked-content';
import { numberTreeValue } from './structure';

export interface Replacement {
  /** The paragraph as it read before the edit. */
  oldText: string;
  /** …and as it reads now. */
  newText: string;
}

export interface StructureReport {
  /** Strings deleted from structure elements. */
  removed: number;
  /** Strings that said exactly the old words and now say the new ones. */
  updated: number;
}

const MAX_DEPTH = 200;
const MAX_CLIMB = 64;

interface Search {
  document: PDFDocument;
  page: PDFPage;
  mcids: ReadonlySet<number>;
  root: PDFDict;
  /** Elements whose strings may quote the edited words: owners and everything above them. */
  affected: Set<PDFDict>;
  seen: Set<PDFDict>;
}

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

function resolve(search: Search, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? search.document.context.lookup(value) : value;
}

/** An element with no `/Pg` could be on any page; only a named OTHER page rules it out. */
function onPage(search: Search, ...holders: PDFDict[]): boolean {
  for (const holder of holders) {
    const page = holder.get(PDFName.of('Pg'));
    if (page instanceof PDFRef) return page === search.page.ref;
  }
  return true;
}

function typeOf(dict: PDFDict): string {
  const type = dict.lookup(PDFName.of('Type'));
  return type instanceof PDFName ? type.decodeText() : '';
}

/** Whether a `/K` entry is marked content of this page that the edit touched. */
function isTouchedContent(search: Search, element: PDFDict, kid: PDFObject | undefined): boolean {
  if (kid instanceof PDFNumber) return onPage(search, element) && search.mcids.has(kid.asNumber());
  if (!(kid instanceof PDFDict) || kid.has(PDFName.of('S'))) return false;
  const mcid = kid.lookup(PDFName.of('MCID'));
  // `/Stm` files the id under a form's own content, which this editor never rewrites.
  if (!(mcid instanceof PDFNumber) || kid.has(PDFName.of('Stm'))) return false;
  return onPage(search, kid, element) && search.mcids.has(mcid.asNumber());
}

function kidsOf(search: Search, element: PDFDict): (PDFObject | undefined)[] {
  const kids = resolve(search, element.get(PDFName.of('K')));
  const entries = kids instanceof PDFArray ? kids.asArray() : [kids];
  return entries.map((entry) => resolve(search, entry));
}

function isElement(kid: PDFObject | undefined): kid is PDFDict {
  if (!(kid instanceof PDFDict)) return false;
  const type = typeOf(kid);
  if (type === 'MCR' || type === 'OBJR') return false;
  return kid.has(PDFName.of('S')) || kid.has(PDFName.of('K'));
}

/** Reads every element's `/K`; an element holding touched content marks itself and its trail. */
function walk(search: Search, element: PDFDict, trail: readonly PDFDict[]): void {
  if (search.seen.has(element) || trail.length > MAX_DEPTH) return;
  search.seen.add(element);
  const here = [...trail, element];
  for (const kid of kidsOf(search, element)) {
    if (isTouchedContent(search, element, kid)) {
      for (const above of here) search.affected.add(above);
    } else if (isElement(kid)) walk(search, kid, here);
  }
}

/** The page's row of the parent tree: one owner per marked-content id. */
function parentRow(search: Search): PDFArray | undefined {
  try {
    const tree = search.root.lookup(PDFName.of('ParentTree'));
    const key = search.page.node.lookup(PDFName.of('StructParents'));
    if (!(tree instanceof PDFDict) || !(key instanceof PDFNumber)) return undefined;
    const row = numberTreeValue(tree, key.asNumber());
    return row instanceof PDFArray ? row : undefined;
  } catch {
    // A malformed number tree: the walk of the structure tree still finds the owners.
    return undefined;
  }
}

function climb(search: Search, owner: PDFObject | undefined): void {
  let current = owner;
  for (let climbed = 0; climbed < MAX_CLIMB && current instanceof PDFDict; climbed += 1) {
    search.affected.add(current);
    current = resolve(search, current.get(PDFName.of('P')));
  }
}

function textOf(search: Search, element: PDFDict, key: PDFName): string | null {
  const value = resolve(search, element.get(key));
  if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return null;
  try {
    return value.decodeText();
  } catch {
    return null;
  }
}

/** The new words, when this string said exactly the old ones; otherwise null. */
function rewritten(said: string | null, replacement: Replacement | undefined): string | null {
  if (said === null || replacement === undefined) return null;
  const fresh = squash(replacement.newText);
  return fresh !== '' && squash(said) === squash(replacement.oldText) ? fresh : null;
}

function clear(
  search: Search,
  element: PDFDict,
  replacement: Replacement | undefined,
  report: StructureReport
): void {
  for (const name of REPLACEMENT_KEYS) {
    const key = PDFName.of(name);
    if (!element.has(key)) continue;
    const fresh = rewritten(textOf(search, element, key), replacement);
    if (fresh === null) {
      element.delete(key);
      report.removed += 1;
    } else {
      element.set(key, PDFHexString.fromText(fresh));
      report.updated += 1;
    }
  }
}

/**
 * Removes (or, where it said exactly the old words, rewrites) the replacement
 * text of every structure element that owns one of `mcids` on `page`, and of
 * every element above those. Nothing happens in a file with no structure tree.
 */
export function clearStructureText(
  document: PDFDocument,
  page: PDFPage,
  mcids: ReadonlySet<number>,
  replacement?: Replacement
): StructureReport {
  const report: StructureReport = { removed: 0, updated: 0 };
  const root = document.catalog.lookup(PDFName.of('StructTreeRoot'));
  if (!(root instanceof PDFDict) || mcids.size === 0) return report;
  const search: Search = { document, page, mcids, root, affected: new Set(), seen: new Set() };
  walk(search, root, []);
  const row = parentRow(search);
  if (row !== undefined) {
    for (const mcid of mcids) climb(search, resolve(search, row.get(mcid)));
  }
  search.affected.delete(root);
  for (const element of search.affected) clear(search, element, replacement, report);
  return report;
}
