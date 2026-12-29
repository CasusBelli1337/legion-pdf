/**
 * Outline (bookmark) READER. pdf-lib has no outline API at all, so this walks
 * the raw /Outlines dictionary tree: /First then /Next for siblings, /First for
 * children, and a destination that may be a direct array, a named destination,
 * or a GoTo action. Unresolvable destinations keep the title and fall back to
 * page 1 rather than dropping the bookmark. That fallback is for the panel
 * alone. A file must never acquire a destination from it.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { BookmarkNode } from '@shared/types';
import { nameAt, pageNumbersByRef, textOf } from './scrub-items-trees';

/** Only full copies may reuse the original destination or action. */
export interface OutlineNode extends BookmarkNode {
  unresolved?: PDFDict;
  children: OutlineNode[];
}

/** Cycle/runaway guard: a malformed outline must not hang the app. */
const MAX_NODES = 20_000;
const MAX_NAME_TREE_DEPTH = 32;

function asRef(object: PDFObject | undefined): PDFRef | undefined {
  return object instanceof PDFRef ? object : undefined;
}

function titleOf(item: PDFDict): string {
  const title = item.lookupMaybe(PDFName.of('Title'), PDFString, PDFHexString);
  const text = title?.decodeText().trim() ?? '';
  return text.length > 0 ? text : '(untitled bookmark)';
}

/** The /Names half of a name-tree node: [key, value, key, value, ...]. */
function scanNamePairs(names: PDFArray | undefined, name: string): PDFObject | undefined {
  for (let index = 0; names !== undefined && index + 1 < names.size(); index += 2) {
    const key = names.lookup(index);
    const keyText = key instanceof PDFString || key instanceof PDFHexString ? key.decodeText() : '';
    if (keyText === name) return names.lookup(index + 1);
  }
  return undefined;
}

/** Walks a /Names name tree (or a flat /Dests dict) for one destination name. */
function lookupNamedDestination(
  seen: Set<PDFDict>,
  name: string,
  node: PDFDict | undefined,
  depth: number
): PDFObject | undefined {
  if (node === undefined || depth > MAX_NAME_TREE_DEPTH || seen.has(node)) return undefined;
  seen.add(node);
  const match = scanNamePairs(node.lookupMaybe(PDFName.of('Names'), PDFArray), name);
  if (match !== undefined) return match;

  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  for (let index = 0; kids !== undefined && index < kids.size(); index += 1) {
    const found = lookupNamedDestination(seen, name, kids.lookupMaybe(index, PDFDict), depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function namedDestination(document: PDFDocument, name: string): PDFObject | undefined {
  const catalog = document.catalog;
  const legacy = catalog.lookupMaybe(PDFName.of('Dests'), PDFDict)?.lookup(PDFName.of(name));
  if (legacy !== undefined) return legacy;
  const tree = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  return lookupNamedDestination(
    new Set(),
    name,
    tree?.lookupMaybe(PDFName.of('Dests'), PDFDict),
    0
  );
}

/** A destination is an array; a dict wraps it under /D; a name points at one. */
export function destinationArray(
  document: PDFDocument,
  value: PDFObject | undefined
): PDFArray | undefined {
  let resolved = document.context.lookup(value);
  for (let depth = 0; depth < MAX_NAME_TREE_DEPTH; depth += 1) {
    if (resolved instanceof PDFArray) return resolved;
    if (resolved instanceof PDFDict) {
      resolved = resolved.lookup(PDFName.of('D'));
      continue;
    }
    const name = textOf(resolved);
    if (name === null) return undefined;
    resolved = namedDestination(document, name);
  }
  return undefined;
}

/** The page a destination (an array, a name, or a dict holding one) points at, if it can be told. */
export function destinationPageOf(
  document: PDFDocument,
  value: PDFObject | undefined,
  pages: ReadonlyMap<string, number>
): number | undefined {
  const array = destinationArray(document, value);
  const target = array !== undefined && array.size() > 0 ? array.get(0) : undefined;
  if (target instanceof PDFRef && pages.has(target.tag)) return pages.get(target.tag);
  const number = document.context.lookup(target);
  if (!(number instanceof PDFNumber)) return undefined;
  const index = number.asNumber();
  return Number.isInteger(index) && index >= 0 && index < document.getPageCount()
    ? index + 1
    : undefined;
}

/** The page a bookmark or link goes to: its /Dest, else its go-to action's /D. */
export function itemPageOf(
  document: PDFDocument,
  item: PDFDict,
  pages: ReadonlyMap<string, number>
): number | undefined {
  const direct = destinationPageOf(document, item.get(PDFName.of('Dest')), pages);
  if (direct !== undefined) return direct;
  const action = item.lookup(PDFName.of('A'));
  if (!(action instanceof PDFDict) || nameAt(action, 'S') !== 'GoTo') return undefined;
  return destinationPageOf(document, action.get(PDFName.of('D')), pages);
}

function outlineNode(
  item: PDFDict,
  page: number | undefined,
  children: OutlineNode[]
): OutlineNode {
  const title = titleOf(item);
  if (page !== undefined) return { title, page, children };
  const node = { title, page: 1, noTarget: true, children };
  if (children.length && !item.has(PDFName.of('Dest')) && !item.has(PDFName.of('A'))) return node;
  return { ...node, unresolved: item };
}

function readSiblings(
  document: PDFDocument,
  first: PDFObject | undefined,
  /** page ref tag → 1-based page number, so a /Dest can name its page. */
  pages: Map<string, number>,
  visited: Set<string>
): OutlineNode[] {
  const nodes: OutlineNode[] = [];
  let ref = asRef(first);
  while (ref !== undefined && !visited.has(ref.tag) && visited.size < MAX_NODES) {
    visited.add(ref.tag);
    const item = document.context.lookupMaybe(ref, PDFDict);
    if (item === undefined) break;
    const children = readSiblings(document, item.get(PDFName.of('First')), pages, visited);
    nodes.push(outlineNode(item, itemPageOf(document, item, pages), children));
    ref = asRef(item.get(PDFName.of('Next')));
  }
  return nodes;
}

/** The document's full outline tree, or an empty array when it has none. */
export function readOutline(document: PDFDocument): OutlineNode[] {
  const root = document.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (root === undefined) return [];
  return readSiblings(
    document,
    root.get(PDFName.of('First')),
    pageNumbersByRef(document),
    new Set()
  );
}

/** Every node in a tree, depth-first — used for count checks and remapping. */
export function countBookmarks(tree: readonly BookmarkNode[]): number {
  return tree.reduce((total, node) => total + 1 + countBookmarks(node.children), 0);
}
