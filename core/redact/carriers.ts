/**
 * The carrier census: every place OUTSIDE the page text where a term can still
 * be read — comments and their pop-ups, links, form fields, bookmarks, document
 * properties, XMP, attachments, named destinations, page labels, accessibility
 * tags, layer names, scripts — and, last, any object no walker claimed.
 *
 * Page text itself is counted elsewhere (residue-scan.ts, page-content.ts):
 * what is on a page the attorney did not mark is theirs to leave. Everything
 * here is text a reader does not see on the page, which is exactly why an
 * attorney cannot be expected to find it by looking.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { TextCarrierHit } from '@shared/types';
import { reachableTagsFrom } from '@core/ops';
import { directViews, gatherViews, normalized } from './carrier-text';
import {
  annotationEntries,
  fieldEntries,
  infoEntries,
  limitsFor,
  markOf,
  outlineEntries,
  pageExtraEntries,
  treeLeaves,
  xmpEntries,
} from './carrier-walkers';
import type { CarrierEntry } from './carrier-walkers';
import { unsearchableAttachments } from './carrier-attachments';

/** What the walkers have reported, so the sweep for leftovers does not name it twice. */
interface Reported {
  claimed: Set<string>;
  /** Parts of larger objects: the lists of a name tree written inside the catalog. */
  told: Set<PDFObject>;
}

function namesTree(document: PDFDocument, key: string): PDFDict | undefined {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  return names?.lookupMaybe(PDFName.of(key), PDFDict);
}

/** A name tree's leaves as the pairs they are: each name with what it names. */
function pairsIn(
  document: PDFDocument,
  tree: string,
  told: Set<PDFObject>
): [name: PDFObject, value: PDFObject][] {
  const leaves = treeLeaves(document, namesTree(document, tree), 'Names', told);
  return leaves.flatMap((name, index) => {
    const value = leaves[index + 1];
    return index % 2 === 0 && value !== undefined ? [[name, value]] : [];
  });
}

function attachmentEntries(document: PDFDocument, { claimed, told }: Reported): CarrierEntry[] {
  return pairsIn(document, 'EmbeddedFiles', told).map((pair, index) => ({
    kind: 'attachment',
    where: 'attached file',
    item: markOf(pair[1], `attached file ${index}`),
    views: pair.flatMap((part) => gatherViews(document.context, part, limitsFor(claimed))),
  }));
}

function destinationEntries(document: PDFDocument, { told }: Reported): CarrierEntry[] {
  const older = document.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict)?.keys() ?? [];
  const named: PDFObject[][] = [
    ...pairsIn(document, 'Dests', told),
    ...older.map((name) => [name]),
  ];
  return named.map((parts, index) => ({
    kind: 'named-destination',
    where: 'named destination',
    item: `destination ${index}`,
    views: parts.flatMap((part) => directViews(part)),
  }));
}

function pageLabelEntries(document: PDFDocument, { claimed, told }: Reported): CarrierEntry[] {
  const labels = document.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict);
  return treeLeaves(document, labels, 'Nums', told)
    .filter((_value, index) => index % 2 === 1)
    .map((value, index) => ({
      kind: 'page-label',
      where: 'page label',
      item: `label ${index}`,
      // A page label's /P is its prefix, not a parent: nothing is skipped here.
      views: gatherViews(document.context, value, { skipKeys: new Set(), claimed }),
    }));
}

function scriptEntries(document: PDFDocument, { claimed, told }: Reported): CarrierEntry[] {
  const opening = document.catalog.get(PDFName.of('OpenAction'));
  const scripts: PDFObject[][] = pairsIn(document, 'JavaScript', told);
  if (opening !== undefined) scripts.push([opening]);
  return scripts.map((parts, index) => ({
    kind: 'javascript',
    where: 'script',
    item: `script ${index}`,
    views: parts.flatMap((part) => gatherViews(document.context, part, limitsFor(claimed))),
  }));
}

function structureEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const root = document.catalog.get(PDFName.of('StructTreeRoot'));
  if (root === undefined) return [];
  // Kids are followed; the page and annotation each element points at are not.
  const limits = limitsFor(claimed, ['ParentTree', 'RoleMap', 'ClassMap', 'IDTree']);
  return [
    {
      kind: 'tags',
      where: 'accessibility tag',
      views: gatherViews(document.context, root, limits),
    },
  ];
}

function layerEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const properties = document.catalog.get(PDFName.of('OCProperties'));
  if (properties === undefined) return [];
  return [
    {
      kind: 'layer',
      where: 'layer name',
      views: gatherViews(document.context, properties, limitsFor(claimed)),
    },
  ];
}

/** Pages, their content and resources: page text, which this census does not judge. */
function pageTags(document: PDFDocument): Set<string> {
  const pages = document.getPages();
  const roots = pages.flatMap((page) =>
    [
      page.node.get(PDFName.of('Contents')),
      page.node.get(PDFName.of('Resources')),
      page.node.Resources(),
    ].filter((value): value is PDFObject => value !== undefined)
  );
  const tags = reachableTagsFrom(document.context, roots);
  for (const page of pages) tags.add(page.ref.tag);
  return tags;
}

/** Anything no walker claimed and no page uses: the leftovers a walker list can miss. */
function otherEntries(document: PDFDocument, { claimed, told }: Reported): CarrierEntry[] {
  const pages = pageTags(document);
  return document.context
    .enumerateIndirectObjects()
    .filter(([ref]) => !claimed.has(ref.tag) && !pages.has(ref.tag))
    .map(([ref, object]) => ({
      kind: 'other' as const,
      where: `object ${ref.objectNumber}`,
      views: directViews(object, told),
    }));
}

/** Every carrier in the document, with every view of its text. */
export function carrierEntries(document: PDFDocument): CarrierEntry[] {
  const claimed = new Set<string>();
  const told = new Set<PDFObject>();
  const named = [
    ...annotationEntries(document, claimed),
    ...fieldEntries(document, claimed),
    ...outlineEntries(document, claimed),
    ...infoEntries(document, claimed),
    ...xmpEntries(document, claimed),
    ...attachmentEntries(document, { claimed, told }),
    ...destinationEntries(document, { claimed, told }),
    ...pageLabelEntries(document, { claimed, told }),
    ...scriptEntries(document, { claimed, told }),
    ...structureEntries(document, claimed),
    ...layerEntries(document, claimed),
    ...pageExtraEntries(document, claimed),
  ];
  return [...named, ...otherEntries(document, { claimed, told })];
}

/** True when any view of the entry reads as the term. */
export function quotes(entry: Pick<CarrierEntry, 'views'>, term: string): boolean {
  const needle = normalized(term.trim());
  return needle.length > 0 && entry.views.some((view) => normalized(view).includes(needle));
}

function hitAt(entry: CarrierEntry, term: string): TextCarrierHit {
  const hit: TextCarrierHit = { kind: entry.kind, term, where: entry.where };
  if (entry.page !== undefined) hit.page = entry.page;
  return hit;
}

/** Where each term can still be read outside the page text; one hit per place and term. */
export function findTermCarriers(
  document: PDFDocument,
  terms: readonly string[]
): TextCarrierHit[] {
  const hits = new Map<string, TextCarrierHit>();
  for (const entry of carrierEntries(document)) {
    for (const term of terms) {
      if (!quotes(entry, term)) continue;
      const key = `${entry.where}|${term}`;
      const hit = hits.get(key) ?? hitAt(entry, term);
      if (entry.item !== undefined) hit.items = [...new Set([...(hit.items ?? []), entry.item])];
      hits.set(key, hit);
    }
  }
  // A file that cannot be searched may hold any term: said, never assumed clean.
  const unsearched = terms.length > 0 ? unsearchableAttachments(document) : [];
  return [...hits.values(), ...unsearched];
}
