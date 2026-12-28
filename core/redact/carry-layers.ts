/**
 * Layers go with the pages a redaction keeps.
 *
 * A kept page is copied as it is, layer marks and all. Without the document's
 * layer list (/OCProperties) those marks mean nothing to a reader, and every
 * layer shows – a layer that was switched OFF suddenly appears on a page the
 * attorney never redacted, in the app, in print and in every other reader
 * (release proof, finding F1).
 *
 * The list has to be copied by the SAME copier that copies the pages: the
 * pages' marks point at group objects, and a second copy of the list would
 * name different ones. So the list rides along on each kept page under a
 * private key, and is moved to the new document's catalog afterwards.
 */

import { PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';

const LAYERS = PDFName.of('OCProperties');
const RIDER = PDFName.of('LibrariusLayers');

/** True when the source has a layer list at all. */
export function hasLayers(source: PDFDocument): boolean {
  return source.catalog.has(LAYERS);
}

/** Hangs the source's layer list on the pages about to be copied. `source` is a throwaway parse. */
export function tagLayers(source: PDFDocument, pages: readonly number[]): void {
  const held = source.catalog.get(LAYERS);
  if (held === undefined) return;
  // By reference, so the copier makes one copy however many pages carry it.
  const ref = held instanceof PDFRef ? held : source.context.register(held);
  for (const page of pages) source.getPage(page - 1).node.set(RIDER, ref);
}

/** Moves the copied layer list from the copied pages to the rebuilt document. */
export function settleLayers(rebuilt: PDFDocument, copied: readonly PDFPage[]): void {
  for (const page of copied) {
    const carried = page.node.get(RIDER);
    if (carried !== undefined && !rebuilt.catalog.has(LAYERS)) rebuilt.catalog.set(LAYERS, carried);
    page.node.delete(RIDER);
  }
}
