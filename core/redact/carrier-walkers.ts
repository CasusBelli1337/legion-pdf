/**
 * Where a PDF keeps words besides its pages, one walker per place. Each walker
 * names what it found in the attorney's terms ("comment on page 9") and hands
 * over every readable view of its text; carriers.ts does the matching.
 */

import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { TextCarrierKind } from '@shared/types';
import { pageAnnotations } from '@core/ops';
import type { PageAnnotation } from '@core/ops';
import { directViews, gatherViews, ownViews } from './carrier-text';
import type { GatherLimits } from './carrier-text';
import { labelOf } from './carrier-labels';

export interface CarrierEntry {
  kind: TextCarrierKind;
  where: string;
  page?: number;
  views: string[];
  /** Which one it is, so a comment that quotes three terms is counted once. */
  item?: string;
  /** Set for annotations: what removing this carrier would remove. */
  annotation?: { page: number; dict: PDFDict; ref: PDFRef | null };
}

const BACK_REFERENCES = ['P', 'Parent', 'IRT', 'Pg', 'Obj', 'StructParent', 'Next', 'Prev'];

export function limitsFor(claimed: Set<string>, extra: readonly string[] = []): GatherLimits {
  return { skipKeys: new Set([...BACK_REFERENCES, ...extra]), claimed };
}

const KIND_OF_SUBTYPE: Record<string, TextCarrierKind> = {
  Link: 'link',
  Widget: 'form-field',
  FileAttachment: 'attachment',
};

/**
 * Marks an object as reported under its own kind, so the sweep for leftovers
 * does not name it again as a hidden part of the file.
 */
function claim(claimed: Set<string>, object: PDFObject | undefined): void {
  if (object instanceof PDFRef) claimed.add(object.tag);
}

/** An object's own mark in the file; `fallback` for one written inside another. */
export function markOf(object: PDFObject | null | undefined, fallback: string): string {
  return object instanceof PDFRef ? object.tag : fallback;
}

/**
 * The field a form box belongs to. A box and its field are often one object,
 * often two, and always one field to the attorney looking at the page.
 */
function fieldMark(
  document: PDFDocument,
  ref: PDFObject | null,
  dict: PDFDict,
  at: string
): string {
  const parent = dict.get(PDFName.of('Parent'));
  const isBareBox = !dict.has(PDFName.of('T')) && parent instanceof PDFRef;
  return isBareBox && lookupDict(document, parent) !== undefined ? parent.tag : markOf(ref, at);
}

/** A pop-up is its comment's window, and a pinned file is the file itself. */
function annotationMark(document: PDFDocument, entry: PageAnnotation, index: number): string {
  const own = markOf(entry.ref, `annotation ${index}`);
  if (entry.subtype === 'Widget') return fieldMark(document, entry.ref, entry.dict, own);
  if (entry.subtype === 'Popup') return markOf(entry.dict.get(PDFName.of('Parent')), own);
  if (entry.subtype === 'FileAttachment') return markOf(entry.dict.get(PDFName.of('FS')), own);
  return own;
}

export function annotationEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  // Pop-ups are walked on their own too: a pop-up whose note does not point
  // back at it would otherwise be found only as a "hidden object".
  return pageAnnotations(document).map((entry, index) => {
    if (entry.ref !== null) claimed.add(entry.ref.tag);
    const kind = KIND_OF_SUBTYPE[entry.subtype] ?? 'comment';
    return {
      kind,
      page: entry.page,
      where: `${labelOf(kind)} on page ${entry.page}`,
      views: gatherViews(document.context, entry.dict, limitsFor(claimed)),
      item: annotationMark(document, entry, index),
      annotation: { page: entry.page, dict: entry.dict, ref: entry.ref },
    };
  });
}

function lookupDict(document: PDFDocument, value: PDFObject | undefined): PDFDict | undefined {
  const object = value === undefined ? undefined : document.context.lookup(value);
  return object instanceof PDFDict ? object : undefined;
}

function listIn(node: PDFDict, key: string, told: Set<PDFObject> | undefined): PDFObject[] {
  const list = node.lookupMaybe(PDFName.of(key), PDFArray);
  if (list !== undefined) told?.add(list);
  // /Limits repeats the first and last name of the list.
  const limits = node.lookup(PDFName.of('Limits'));
  if (limits !== undefined) told?.add(limits);
  return list?.asArray() ?? [];
}

/**
 * A name or number tree's leaves: [key, value, key, value, ...] at every level.
 * The lists they stood in are added to `told`, for the sweep for leftovers.
 */
export function treeLeaves(
  document: PDFDocument,
  root: PDFDict | undefined,
  leafKey: string,
  told?: Set<PDFObject>
): PDFObject[] {
  const leaves: PDFObject[] = [];
  const seen = new Set<PDFDict>();
  const pending = root === undefined ? [] : [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (seen.has(node)) continue;
    seen.add(node);
    leaves.push(...listIn(node, leafKey, told));
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? [];
    for (const kid of kids) {
      const dict = lookupDict(document, kid);
      if (dict !== undefined) pending.push(dict);
    }
  }
  return leaves;
}

export function fieldEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const form = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (form === undefined) return [];
  const entries: CarrierEntry[] = [];
  const pending = form.lookupMaybe(PDFName.of('Fields'), PDFArray)?.asArray() ?? [];
  const seen = new Set<PDFDict>();
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const field = lookupDict(document, next);
    if (field === undefined || seen.has(field)) continue;
    seen.add(field);
    claim(claimed, next);
    pending.push(...(field.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? []));
    const views = [
      ...gatherViews(document.context, field, limitsFor(claimed, ['Kids', 'AP'])),
      ...directViews(field),
    ];
    const item = fieldMark(document, next, field, `field ${entries.length}`);
    entries.push({ kind: 'form-field', where: 'form field', views, item });
  }
  const xfa = form.get(PDFName.of('XFA'));
  if (xfa !== undefined) {
    const views = gatherViews(document.context, xfa, limitsFor(claimed));
    entries.push({ kind: 'form-field', where: 'form data (XFA)', views });
  }
  return entries;
}

export function outlineEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const outlines = document.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const entries: CarrierEntry[] = [];
  const seen = new Set<PDFDict>();
  const pending = [outlines?.get(PDFName.of('First'))];
  for (let next = pending.pop(); next !== undefined || pending.length > 0; next = pending.pop()) {
    const item = lookupDict(document, next);
    if (item === undefined || seen.has(item)) continue;
    seen.add(item);
    claim(claimed, next);
    pending.push(item.get(PDFName.of('Next')), item.get(PDFName.of('First')));
    const limits = limitsFor(claimed, ['First', 'Last', 'Dest', 'Count']);
    entries.push({
      kind: 'bookmark',
      where: 'bookmark',
      item: markOf(next, `bookmark ${entries.length}`),
      views: [...gatherViews(document.context, item, limits), ...directViews(item)],
    });
  }
  return entries;
}

export function infoEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const infoRef = document.context.trailerInfo.Info;
  if (infoRef instanceof PDFRef) claimed.add(infoRef.tag);
  const info = lookupDict(document, infoRef);
  return (info?.entries() ?? []).map(([key, value]) => ({
    kind: 'document-info' as const,
    where: `document property ${key.decodeText()}`,
    item: key.decodeText(),
    views: ownViews(document.context.lookup(value) ?? value),
  }));
}

/** Every XMP packet, wherever it hangs: document, pages, pictures, fonts. */
export function xmpEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  const entries: CarrierEntry[] = [];
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFStream ? object.dict : object;
    if (!(dict instanceof PDFDict)) continue;
    const metadata = dict.get(PDFName.of('Metadata'));
    if (metadata === undefined) continue;
    const where =
      ref === document.context.trailerInfo.Root ? 'XMP metadata' : 'XMP metadata (inside the file)';
    entries.push({
      kind: 'xmp-metadata',
      where,
      item: markOf(metadata, ref.tag),
      views: gatherViews(document.context, metadata, limitsFor(claimed)),
    });
  }
  return entries;
}

/** What a page dictionary carries besides its content: private data, dates, actions. */
const PAGE_CONTENT_KEYS = ['Contents', 'Resources', 'Annots', 'Parent', 'Thumb', 'Metadata', 'B'];

export function pageExtraEntries(document: PDFDocument, claimed: Set<string>): CarrierEntry[] {
  return document.getPages().map((page, index) => ({
    kind: 'other' as const,
    page: index + 1,
    where: `page ${index + 1} private data`,
    views: gatherViews(document.context, page.node, limitsFor(claimed, PAGE_CONTENT_KEYS)),
  }));
}
