/**
 * Alternate text: the descriptions and replacement text a tagged PDF keeps for
 * screen readers, search and copy. It lives in three places, all read here:
 *
 * - structure elements (/Alt on a figure, /ActualText on a span, /E on an
 *   abbreviation) in the structure tree;
 * - property lists filed in a resource dictionary's /Properties and named by
 *   `/Span /MC0 BDC`;
 * - property lists written inline in the drawing instructions
 *   (scrub-items-marked.ts).
 *
 * Nothing about it shows on the page, so it can say something the page does
 * not – a draft's wording, a name. `mismatched` counts the descriptions whose
 * words are not on the page they describe.
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import { contentOwners, type ContentOwner } from './scrub-items-owners';
import { ALT_KEYS, markedEntries } from './scrub-items-marked';
import { pageNumbersByRef, textOf } from './scrub-items-trees';

export interface AltEntry {
  key: string;
  text: string;
  /** 1-based page it sits on, when that can be told. */
  page: number | null;
  /** The dictionary holding it; null for an entry inside drawing instructions. */
  holder: PDFDict | null;
}

/** Arrays count as a level, so this is about 64 levels of elements. */
const MAX_DEPTH = 128;

function entriesIn(holder: PDFDict, page: number | null): AltEntry[] {
  return ALT_KEYS.filter((key) => holder.has(PDFName.of(key))).map((key) => ({
    key,
    text: textOf(holder.lookup(PDFName.of(key))) ?? '',
    page,
    holder,
  }));
}

interface Pending {
  object: PDFObject | undefined;
  page: number | null;
  depth: number;
}

/** The page a /Pg entry names, or null. Kids are often bare numbers (MCIDs): no page there. */
function pageAt(object: PDFObject | undefined, pages: Map<string, number>): number | null {
  const page = object instanceof PDFDict ? object.get(PDFName.of('Pg')) : undefined;
  return page instanceof PDFRef ? (pages.get(page.tag) ?? null) : null;
}

/** The first page a kid names: marked-content and object references carry their own /Pg. */
function kidPage(element: PDFDict, pages: Map<string, number>): number | null {
  const kids = element.lookup(PDFName.of('K'));
  const list = kids instanceof PDFArray ? kids.asArray() : [kids];
  for (const kid of list) {
    const page = pageAt(element.context.lookup(kid), pages);
    if (page !== null) return page;
  }
  return null;
}

function elementPage(
  element: PDFDict,
  inherited: number | null,
  pages: Map<string, number>
): number | null {
  return pageAt(element, pages) ?? inherited ?? kidPage(element, pages);
}

/** Every structure element's alternate text, with the page it describes. */
function structureEntries(document: PDFDocument): AltEntry[] {
  const root = document.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict);
  const pages = pageNumbersByRef(document);
  const found: AltEntry[] = [];
  const seen = new Set<PDFObject>();
  const pending: Pending[] = [{ object: root?.get(PDFName.of('K')), page: null, depth: 0 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const object = document.context.lookup(next.object);
    if (object === undefined || seen.has(object) || next.depth > MAX_DEPTH) continue;
    seen.add(object);
    const { page, depth } = next;
    if (object instanceof PDFArray) {
      pending.push(...object.asArray().map((item) => ({ object: item, page, depth: depth + 1 })));
    }
    if (!(object instanceof PDFDict) || !object.has(PDFName.of('S'))) continue;
    const own = elementPage(object, page, pages);
    found.push(...entriesIn(object, own));
    pending.push({ object: object.get(PDFName.of('K')), page: own, depth: depth + 1 });
  }
  return found;
}

/** Named property lists (`/Span /MC0 BDC`) in each owner's /Properties. */
function propertyEntries(owners: readonly ContentOwner[]): AltEntry[] {
  const seen = new Set<PDFDict>();
  const found: AltEntry[] = [];
  for (const owner of owners) {
    const lists = owner.resources?.lookupMaybe(PDFName.of('Properties'), PDFDict);
    for (const key of lists?.keys() ?? []) {
      const list = lists?.lookupMaybe(key, PDFDict);
      if (list === undefined || seen.has(list)) continue;
      seen.add(list);
      found.push(...entriesIn(list, owner.page));
    }
  }
  return found;
}

/** Inline property lists in pages and graphics. */
function inlineEntries(owners: readonly ContentOwner[]): AltEntry[] {
  return owners
    .filter((owner) => owner.kind !== 'type3' && owner.content !== null)
    .flatMap((owner) =>
      markedEntries(owner.content ?? new Uint8Array()).map((entry) => ({
        key: entry.key,
        text: entry.text,
        page: owner.page,
        holder: null,
      }))
    );
}

/** Every piece of alternate text in the document, wherever it is kept. */
export function altEntries(document: PDFDocument): AltEntry[] {
  const owners = contentOwners(document);
  return [...structureEntries(document), ...propertyEntries(owners), ...inlineEntries(owners)];
}

/** The entries held in dictionaries (tree and named lists), for removal by key. */
export function dictionaryEntries(document: PDFDocument): AltEntry[] {
  return [...structureEntries(document), ...propertyEntries(contentOwners(document))];
}
