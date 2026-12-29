/** Copy on write for edits to the drawing instructions of a page that shares them. */

import { PDFArray, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRawStream } from 'pdf-lib';
import { privatizePageContents } from '../stamps/page-contents';
import type { Span } from './remove-text-in-rect';

function contentSlots(page: PDFPage) {
  const contents = page.node.Contents();
  return contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.Contents)];
}

const counted = new WeakMap<PDFDocument, Map<PDFRef, number>>();

/**
 * How often each stream is drawn as page content, counted once per open document.
 * Edits only ever take pages away from a stream, so a count can be too high later
 * (one copy more, dropped again on saving) and never too low.
 */
function usesIn(document: PDFDocument): Map<PDFRef, number> {
  const known = counted.get(document);
  if (known !== undefined) return known;
  const uses = new Map<PDFRef, number>();
  for (const page of document.getPages()) {
    for (const entry of contentSlots(page)) {
      if (entry instanceof PDFRef) uses.set(entry, (uses.get(entry) ?? 0) + 1);
    }
  }
  counted.set(document, uses);
  return uses;
}

export type StreamWriter = (span: Span, replacement: PDFRawStream, index: number) => void;

/**
 * Writes rewritten streams back to this page alone. A stream drawn once keeps its
 * reference; one drawn elsewhere too gets a new one, in the slot edited here only.
 * Installing a font may have wrapped the page's list in q/Q since the spans were read,
 * hence the offset.
 */
export function privateStreamWriter(page: PDFPage, spans: readonly Span[]): StreamWriter {
  const uses = usesIn(page.doc);
  privatizePageContents(page);
  const entries = contentSlots(page);
  const offset = entries.indexOf(spans[0]?.stream.ref);
  const { context } = page.doc;
  return ({ stream: { ref } }, replacement, index) => {
    if ((uses.get(ref) ?? 1) < 2) {
      context.assign(ref, replacement);
      return;
    }
    const slot = offset + index;
    if (offset < 0 || entries[slot] !== ref)
      throw new Error('Could not locate the text to edit, so nothing was changed.');
    const contents = page.node.Contents();
    const own = context.register(replacement);
    if (contents instanceof PDFArray) contents.set(slot, own);
    else page.node.set(PDFName.Contents, own);
  };
}
