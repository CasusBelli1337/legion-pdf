/**
 * What counts as an annotation, and which ones a document still shows.
 *
 * Read tolerantly: this runs over every object a copied page dragged in, and a
 * malformed entry somewhere in a file must not stop pages from being deleted.
 */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFContext, PDFDocument } from 'pdf-lib';
import { COMMENT_SUBTYPES } from './scrub-comments';

/** PDF 32000-1 §12.5.6: every annotation type, comments included. */
const ANNOTATION_SUBTYPES: ReadonlySet<string> = new Set([
  ...COMMENT_SUBTYPES,
  'Link',
  'Popup',
  'FileAttachment',
  'Movie',
  'Widget',
  'Screen',
  'PrinterMark',
  'TrapNet',
  'Watermark',
  '3D',
  'Projection',
  'RichMedia',
]);

/** A name entry as text, or undefined when it is missing or not a name. */
export function nameEntry(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

/**
 * An annotation says /Type /Annot, or carries an annotation /Subtype and no
 * /Type at all. A dict with some other /Type is never one: a rich-media
 * instance says /Subtype /Sound or /3D too.
 */
export function isAnnotation(object: unknown): object is PDFDict {
  if (!(object instanceof PDFDict)) return false;
  const type = nameEntry(object, 'Type');
  if (type !== undefined) return type === 'Annot';
  return ANNOTATION_SUBTYPES.has(nameEntry(object, 'Subtype') ?? '');
}

export function isWidget(dict: PDFDict): boolean {
  return nameEntry(dict, 'Subtype') === 'Widget';
}

/** The dict an entry points at, or undefined when it is missing or not a dict. */
export function dictEntry(context: PDFContext, dict: PDFDict, key: string): PDFDict | undefined {
  const value = context.lookup(dict.get(PDFName.of(key)));
  return value instanceof PDFDict ? value : undefined;
}

/** The array an entry points at, or undefined when it is missing or not an array. */
export function arrayEntry(context: PDFContext, dict: PDFDict, key: string): PDFArray | undefined {
  const value = context.lookup(dict.get(PDFName.of(key)));
  return value instanceof PDFArray ? value : undefined;
}

function listedOnPages(document: PDFDocument): Set<PDFDict> {
  const listed = new Set<PDFDict>();
  for (const page of document.getPages()) {
    const annots = arrayEntry(document.context, page.node, 'Annots');
    for (const entry of annots?.asArray() ?? []) {
      const dict = document.context.lookup(entry);
      if (dict instanceof PDFDict) listed.add(dict);
    }
  }
  return listed;
}

/**
 * The annotations the document still shows: every one a page lists, with two
 * corrections. A pop-up is part of its note, so a listed pop-up whose note is
 * gone goes too (it can hold a copy of the note's text), and the pop-up of a
 * kept note stays even when no page lists it.
 */
export function keptAnnotations(document: PDFDocument): Set<PDFDict> {
  const { context } = document;
  const listed = listedOnPages(document);
  const kept = new Set<PDFDict>();
  for (const dict of listed) {
    const owner = dictEntry(context, dict, 'Parent');
    const orphanPopup = nameEntry(dict, 'Subtype') === 'Popup' && owner !== undefined;
    if (orphanPopup && !listed.has(owner)) continue;
    kept.add(dict);
    const popup = dictEntry(context, dict, 'Popup');
    const popupOwner = popup === undefined ? undefined : dictEntry(context, popup, 'Parent');
    if (popup !== undefined && (popupOwner === undefined || popupOwner === dict)) kept.add(popup);
  }
  return kept;
}
