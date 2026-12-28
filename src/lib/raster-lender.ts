/**
 * The open tab's pdf.js document, lent to a raster.
 *
 * The viewer keeps one parsed document per tab (`pdf-document-cache`), so a page
 * drawn for OCR, redaction or export borrows that one: parsing a 300 MB scan
 * again for every page held several more copies of it at once.
 *
 * The viewer holds only the tab on screen. When the run is on a tab the attorney
 * has moved away from, nothing else keeps the document between two pages, so the
 * last one borrowed is kept a few seconds rather than parsed again for each.
 */

import { acquireDocument, releaseDocument } from '../components/viewer/pdf-document-cache';
import type { PDFDocumentProxy } from './pdfjs';

/** Longer than the gap between two pages of a run, short enough to give the memory back. */
export const KEEP_MS = 5_000;

let kept: { bytes: Uint8Array; timer: ReturnType<typeof setTimeout> } | null = null;

function letGo(): void {
  if (kept === null) return;
  const { bytes, timer } = kept;
  kept = null;
  clearTimeout(timer);
  releaseDocument(bytes);
}

/** Takes over the caller's hold on `bytes`, in place of whatever was kept before. */
function keepForNextPage(bytes: Uint8Array): void {
  letGo();
  kept = { bytes, timer: setTimeout(letGo, KEEP_MS) };
}

export async function withOpenDocument<T>(
  bytes: Uint8Array,
  work: (document: PDFDocumentProxy) => Promise<T>
): Promise<T> {
  let isLoaded = false;
  try {
    const document = await acquireDocument(bytes);
    isLoaded = true;
    return await work(document);
  } finally {
    // A load that failed is not kept, or it would fail the next page as well.
    if (isLoaded) keepForNextPage(bytes);
    else releaseDocument(bytes);
  }
}
