/**
 * Notes and form answers that rode along with a kept page.
 *
 * pdf-lib's copier follows every reference on the pages it copies. A form
 * answer belongs to its field, and the field lists every one of its boxes: copy
 * the box on page 1 and the box on page 2 comes too, appearance and all. A
 * reply points at the note it answers, a pop-up at its note, a "Clear form"
 * button at the fields it clears. When page 2 was deleted, those notes and
 * boxes are on no page any more, so no reader shows them, but they are in the
 * file, and so is what was typed into them.
 *
 * So once the pages are in place, an annotation stays only when a page of the
 * document lists it, and every other reference to one is cut: from a field's
 * kids, a reply, a pop-up, the form's field list and calculation order, and
 * the structure tree. A field left with no box at all goes with them, value
 * and all; one that keeps a box keeps its value. Nothing is deleted here: the
 * save sweep (scrub-reachable.ts) leaves out what nothing reaches any more.
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { planFieldCuts } from './scrub-annots-fields';
import { isAnnotation, isWidget, keptAnnotations, nameEntry } from './scrub-annots-kinds';
import { reachableTags, rewriteRefsEverywhere } from './scrub-reachable';

export interface AnnotationCut {
  /** Annotations (notes, pop-ups, links, form boxes) that were on no page and were cut. */
  annotationsCut: number;
  /** Form fields that had boxes, none of them left on a page, cut with their values. */
  fieldsDropped: number;
}

function reachableObjects(context: PDFContext): [PDFRef, PDFObject][] {
  const reached = reachableTags(context);
  return context.enumerateIndirectObjects().filter(([ref]) => reached.has(ref.tag));
}

/** A structure-tree entry (an OBJR) standing for an annotation that is going. */
function marksDoomed(context: PDFContext, entry: PDFObject, doomed: ReadonlySet<string>): boolean {
  const item = context.lookup(entry);
  if (!(item instanceof PDFDict) || nameEntry(item, 'Type') !== 'OBJR') return false;
  const target = item.get(PDFName.of('Obj'));
  return target instanceof PDFRef && doomed.has(target.tag);
}

/**
 * Takes a going annotation's OBJR out of its structure element, whole: cutting
 * only its /Obj would leave an entry that stands for nothing, which the PDF
 * rules do not allow.
 */
function cutStructureEntries(
  context: PDFContext,
  holders: readonly PDFObject[],
  doomed: ReadonlySet<string>
): void {
  const key = PDFName.of('K');
  for (const holder of holders) {
    if (!(holder instanceof PDFDict) || !holder.has(key)) continue;
    const items = context.lookup(holder.get(key));
    if (!(items instanceof PDFArray)) {
      if (items !== undefined && marksDoomed(context, items, doomed)) holder.delete(key);
      continue;
    }
    for (let index = items.size() - 1; index >= 0; index -= 1) {
      if (marksDoomed(context, items.get(index), doomed)) items.remove(index);
    }
  }
}

/**
 * After pages were copied into `document`: keep an annotation or widget only if
 * a page of `document` lists it in /Annots. Cut every other reference to one
 * (from /Kids, /IRT, /Popup, /Parent, AcroForm /Fields and /CO, struct-tree
 * OBJR) and drop form fields left with no widget at all, values and
 * appearances included, so the save sweep removes them.
 */
export function cutOrphanAnnotations(document: PDFDocument): AnnotationCut {
  const { context } = document;
  const reachable = reachableObjects(context);
  const kept = keptAnnotations(document);
  const annotations = reachable.map(([, object]) => object).filter(isAnnotation);
  const fields = planFieldCuts(document, kept, annotations.filter(isWidget));
  const doomed = new Set<PDFDict>(fields.cut);
  for (const annotation of annotations) if (!kept.has(annotation)) doomed.add(annotation);
  if (doomed.size === 0) return { annotationsCut: 0, fieldsDropped: 0 };

  const doomedTags = new Set<string>();
  for (const [ref, object] of reachable) {
    if (object instanceof PDFDict && doomed.has(object)) doomedTags.add(ref.tag);
  }
  cutStructureEntries(
    context,
    reachable.map(([, object]) => object),
    doomedTags
  );
  rewriteRefsEverywhere(context, (ref) => (doomedTags.has(ref.tag) ? null : undefined));
  return {
    annotationsCut: [...doomed].filter(isAnnotation).length,
    fieldsDropped: fields.fieldsDropped,
  };
}
