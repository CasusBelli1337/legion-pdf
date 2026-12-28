/**
 * Comments and markup: the annotations a reviewer adds on top of a page —
 * sticky notes, highlights, typed text boxes, stamps, drawings — with their
 * pop-up windows and reply chains. Links, form fields and the like are not
 * comments and are never touched here.
 *
 * Removing one means removing it EVERYWHERE it is referenced, not just from the
 * page: a reply points at its parent and a tagged file's structure tree points
 * at the annotation, and either reference alone keeps the object (and its text)
 * in the saved file.
 */

import { PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFArray } from 'pdf-lib';
import { unlinkEverywhere } from './scrub-reachable';

/** PDF 32000-1 §12.5.6: the markup annotation types, plus Redact (unapplied marks). */
export const COMMENT_SUBTYPES: ReadonlySet<string> = new Set([
  'Text',
  'FreeText',
  'Line',
  'Square',
  'Circle',
  'Polygon',
  'PolyLine',
  'Highlight',
  'Underline',
  'Squiggly',
  'StrikeOut',
  'Caret',
  'Stamp',
  'Ink',
  'Sound',
  'Redact',
]);

const POPUP = 'Popup';
const FILE_ATTACHMENT = 'FileAttachment';

export function subtypeOf(annotation: PDFDict | undefined): string {
  return annotation?.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? '';
}

export interface PageAnnotation {
  page: number;
  index: number;
  dict: PDFDict;
  ref: PDFRef | null;
  subtype: string;
}

export function pageAnnotations(document: PDFDocument): PageAnnotation[] {
  const found: PageAnnotation[] = [];
  document.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    for (let index = 0; annots !== undefined && index < annots.size(); index += 1) {
      const dict = annots.lookupMaybe(index, PDFDict);
      if (dict === undefined) continue;
      const raw = annots.get(index);
      const ref = raw instanceof PDFRef ? raw : null;
      found.push({ page: pageIndex + 1, index, dict, ref, subtype: subtypeOf(dict) });
    }
  });
  return found;
}

/** Comments the attorney would recognise as one each — pop-ups are part of their note. */
export function countComments(document: PDFDocument): number {
  return pageAnnotations(document).filter((entry) => COMMENT_SUBTYPES.has(entry.subtype)).length;
}

/** True when a pop-up's owner is going (or is not there at all). */
function orphanedPopup(entry: PageAnnotation, doomed: ReadonlySet<PDFDict>): boolean {
  const parent = entry.dict.lookupMaybe(PDFName.of('Parent'), PDFDict);
  return parent === undefined || doomed.has(parent);
}

/**
 * Removes the annotations `select` picks, their pop-ups, and every reference
 * to them. Returns how many of the selected (non-pop-up) annotations went.
 */
export function removeAnnotations(
  document: PDFDocument,
  select: (entry: PageAnnotation) => boolean
): number {
  const all = pageAnnotations(document);
  const chosen = all.filter((entry) => entry.subtype !== POPUP && select(entry));
  const doomedDicts = new Set(chosen.map((entry) => entry.dict));
  const popups = all.filter(
    (entry) => entry.subtype === POPUP && orphanedPopup(entry, doomedDicts)
  );
  const going = new Set([...chosen, ...popups]);

  document.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    if (annots === undefined) return;
    const keep = annotsKept(document, annots, pageIndex + 1, going);
    if (keep.size() === 0) page.node.delete(PDFName.of('Annots'));
    else page.node.set(PDFName.of('Annots'), keep);
  });
  const refs = [...going].map((entry) => entry.ref).filter((ref): ref is PDFRef => ref !== null);
  unlinkEverywhere(document.context, refs);
  return chosen.length;
}

function annotsKept(
  document: PDFDocument,
  annots: PDFArray,
  page: number,
  going: ReadonlySet<PageAnnotation>
): PDFArray {
  const goingHere = new Set(
    [...going].filter((entry) => entry.page === page).map((entry) => entry.index)
  );
  const kept = annots.asArray().filter((_value, index) => !goingHere.has(index));
  return document.context.obj(kept);
}

/** Every comment and its pop-up. File attachments pinned to a page are not comments. */
export function removeComments(document: PDFDocument): number {
  return removeAnnotations(
    document,
    (entry) => COMMENT_SUBTYPES.has(entry.subtype) && entry.subtype !== FILE_ATTACHMENT
  );
}
