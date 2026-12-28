/**
 * The places a document writes words outside its pages' drawn text, each with
 * where it points or sits: bookmark titles, named destinations, link tooltips
 * (`/Contents` of a link) and form-field tooltips (`/TU`). Read defensively and
 * capped: an outline that loops back on itself must not hang the app.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { WordCopyKind } from '@shared/types';
import { destinationPageOf, itemPageOf } from '../ops/bookmarks-read';
import { pageNumbersByRef, treeEntries } from '../ops/scrub-items-trees';

const MOST_ITEMS = 20_000;
const MOST_PARENTS = 32;

export type TextKey = 'Title' | 'Contents' | 'TU';

export interface Holder {
  kind: WordCopyKind;
  /** The dictionary's reference tag ("12 0 R"), or a destination's name. */
  id: string;
  text: string;
  /** The page it points at or sits on; null when that cannot be told. */
  page: number | null;
  /** Where the text is written; absent for a destination, whose text is its name. */
  dict?: PDFDict;
  key?: TextKey;
}

function stringAt(dict: PDFDict, key: TextKey): string | null {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
}

function bookmarks(document: PDFDocument, pages: ReadonlyMap<string, number>): Holder[] {
  const found: Holder[] = [];
  const root = document.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const pending: Array<PDFObject | undefined> =
    root === undefined ? [] : [root.get(PDFName.of('First'))];
  const seen = new Set<string>();
  while (pending.length > 0 && seen.size < MOST_ITEMS) {
    const ref = pending.pop();
    if (!(ref instanceof PDFRef) || seen.has(ref.tag)) continue;
    seen.add(ref.tag);
    const item = document.context.lookupMaybe(ref, PDFDict);
    if (item === undefined) continue;
    const text = stringAt(item, 'Title');
    const page = itemPageOf(document, item, pages) ?? null;
    if (text !== null)
      found.push({ kind: 'bookmark', id: ref.tag, text, page, dict: item, key: 'Title' });
    pending.push(item.get(PDFName.of('Next')), item.get(PDFName.of('First')));
  }
  return found;
}

function destinations(document: PDFDocument, pages: ReadonlyMap<string, number>): Holder[] {
  const legacy = document.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const tree = names?.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const entries = [
    ...(legacy?.entries() ?? []).map(([key, value]) => ({ name: key.decodeText(), value })),
    ...treeEntries(tree, 'Names').map((entry) => ({ name: entry.name, value: entry.value })),
  ];
  return entries.map(({ name, value }) => ({
    kind: 'destination' as const,
    id: name,
    text: name,
    page: destinationPageOf(document, value, pages) ?? null,
  }));
}

/** The field dictionary a widget belongs to that carries a tooltip, walking up its parents. */
function tooltipOwner(document: PDFDocument, ref: PDFRef): { ref: PDFRef; dict: PDFDict } | null {
  let current: PDFObject | undefined = ref;
  for (let depth = 0; current instanceof PDFRef && depth < MOST_PARENTS; depth += 1) {
    const dict: PDFDict | undefined = document.context.lookupMaybe(current, PDFDict);
    if (dict === undefined) return null;
    if (stringAt(dict, 'TU') !== null) return { ref: current, dict };
    current = dict.get(PDFName.of('Parent'));
  }
  return null;
}

function annotationRefs(document: PDFDocument, pageIndex: number): PDFRef[] {
  const annots = document.getPage(pageIndex).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  return (annots?.asArray() ?? []).filter((entry): entry is PDFRef => entry instanceof PDFRef);
}

function linkTooltip(ref: PDFRef, annot: PDFDict, page: number): Holder | null {
  const text = stringAt(annot, 'Contents');
  return text === null
    ? null
    : { kind: 'link', id: ref.tag, text, page, dict: annot, key: 'Contents' };
}

function fieldTooltip(document: PDFDocument, ref: PDFRef, page: number): Holder | null {
  const owner = tooltipOwner(document, ref);
  const text = owner === null ? null : stringAt(owner.dict, 'TU');
  if (owner === null || text === null) return null;
  return { kind: 'field', id: owner.ref.tag, text, page, dict: owner.dict, key: 'TU' };
}

function annotationTooltip(document: PDFDocument, ref: PDFRef, page: number): Holder | null {
  const annot = document.context.lookupMaybe(ref, PDFDict);
  const subtype = annot?.lookup(PDFName.of('Subtype'));
  if (annot === undefined || !(subtype instanceof PDFName)) return null;
  if (subtype.decodeText() === 'Link') return linkTooltip(ref, annot, page);
  return subtype.decodeText() === 'Widget' ? fieldTooltip(document, ref, page) : null;
}

/** Link and field tooltips on one page (1-based); a field with several widgets counts once. */
function pageTooltips(document: PDFDocument, page: number): Holder[] {
  const found = new Map<string, Holder>();
  for (const ref of annotationRefs(document, page - 1)) {
    const holder = annotationTooltip(document, ref, page);
    if (holder !== null && !found.has(holder.id)) found.set(holder.id, holder);
  }
  return [...found.values()];
}

/** Every holder in the document: bookmarks and destinations, and the tooltips of every page. */
export function allHolders(document: PDFDocument): Holder[] {
  const pages = pageNumbersByRef(document);
  const tooltips = document.getPages().flatMap((_page, index) => pageTooltips(document, index + 1));
  return [...bookmarks(document, pages), ...destinations(document, pages), ...tooltips];
}

/** The holders that point at, or sit on, one page (1-based). */
export function holdersOnPage(document: PDFDocument, page: number): Holder[] {
  const pages = pageNumbersByRef(document);
  const pointing = [...bookmarks(document, pages), ...destinations(document, pages)].filter(
    (holder) => holder.page === page
  );
  return [...pointing, ...pageTooltips(document, page)];
}
