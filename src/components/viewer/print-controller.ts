/**
 * Printing. Chromium prints what is in the DOM, and the viewer only ever has a
 * handful of pages there, so before the print dialog opens we build a hidden
 * sheet holding EVERY page rastered at print resolution – but a page too large
 * to draw, which is left out and named once (print-pages.ts). `print.css`
 * hides the app and shows that sheet for `@media print` only.
 *
 * Preparing a long document takes real time, so it reports "Preparing page N of
 * M" on the status bar the whole way through.
 *
 * The sheet alone is not enough to get the page count right: the paper has to
 * be named too. A `<style>` carrying the document's own page size as an @page
 * rule is injected here while the sheet is up and removed with it — see
 * print-layout.ts for why leaving the size to Chromium printed every page twice.
 */

import { useAppStore } from '../../app/store';
import { sessionArrived } from '../../lib/session-arrived';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { printLayersOf } from '../../lib/print-layers';
import { acquireDocument, releaseDocument } from './pdf-document-cache';
import { PAGE_STYLE_ID, pageSizeRule } from './print-layout';
import type { PrintPageSize } from './print-layout';
import { drawSheet, sheetNotice } from './print-pages';
import type { DrawnPage, DrawnSheet } from './print-pages';

/** Print resolution. Long documents drop down so the sheet stays in memory. */
const DPI_SMALL = 150;
const DPI_LARGE = 110;
const LARGE_DOCUMENT = 200;

export interface PrintSheetState {
  /** Blob URLs, one per page, in document order. */
  pages: readonly string[];
  total: number;
}

const EMPTY: PrintSheetState = { pages: [], total: 0 };
let state: PrintSheetState = EMPTY;
/** Bumped by finishPrint (and by a second print), so an in-flight prepare stops. */
let generation = 0;
const listeners = new Set<() => void>();

export function subscribePrintSheet(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPrintSheet(): PrintSheetState {
  return state;
}

function publish(next: PrintSheetState): void {
  state = next;
  for (const listener of listeners) listener();
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** The paper the sheet prints on. Replaces any rule left by an earlier print. */
function applyPageSize(size: PrintPageSize): void {
  removePageSize();
  const style = document.createElement('style');
  style.id = PAGE_STYLE_ID;
  style.textContent = pageSizeRule(size);
  // Last in <head>: it has to outrank the `size: auto` fallback in print.css.
  document.head.append(style);
}

function removePageSize(): void {
  document.getElementById(PAGE_STYLE_ID)?.remove();
}

async function renderPageImage(
  pdf: PDFDocumentProxy,
  page: number,
  scale: number
): Promise<DrawnPage> {
  const pdfPage = await pdf.getPage(page);
  const viewport = pdfPage.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('The browser refused a 2D canvas context.');
  // pdfjs renders into the context when `canvas` is explicitly null.
  await pdfPage.render({
    canvas: null,
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport,
    // Paper gets the layers set to print, not the layers set for the screen: a
    // print-only layer prints here as it does from any other PDF reader.
    optionalContentConfigPromise: printLayersOf(pdf),
  }).promise;
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  if (blob.size === 0) throw new Error(`Page ${page} produced no printable image.`);
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  // Decoded up front so the print dialog never captures a half-drawn sheet.
  await image.decode();
  return { url, size: { width: viewport.width / scale, height: viewport.height / scale } };
}

/**
 * Build the hidden print sheet for a document. Call `finishPrint()` afterwards,
 * whether the dialog was used or cancelled.
 */
export async function preparePrint(docId: string): Promise<void> {
  const mine = ++generation;
  // A move may already be complete in main but still on its way to the tab.
  const source = await window.librarius.file.read(docId);
  const store = useAppStore.getState();
  const tab = store.sessions.find((session) => session.id === docId);
  if (!tab) throw new Error('That document is not open any more.');
  sessionArrived(source);
  const bytes =
    source.revision !== undefined && tab.revision === source.revision ? tab.bytes : source.bytes;
  const pdf = await acquireDocument(bytes);
  try {
    const total = pdf.numPages;
    const scale = (total > LARGE_DOCUMENT ? DPI_LARGE : DPI_SMALL) / 72;
    const sheet = await drawSheet(total, {
      draw: (page) => renderPageImage(pdf, page, scale),
      before: (page) => store.setBusy(`Preparing page ${page} of ${total} for printing`),
      after: ({ urls }) => {
        if (generation !== mine) {
          for (const url of urls) URL.revokeObjectURL(url);
          throw new Error('Preparing the document for printing was stopped.');
        }
        publish({ pages: [...urls], total: urls.length });
      },
    });
    settlePaper(docId, sheet);
    await nextPaint();
    await nextPaint();
  } finally {
    store.setBusy(null);
    releaseDocument(bytes);
  }
}

/** Name the paper, and say once what the attorney should know about the sheet. */
function settlePaper(docId: string, sheet: DrawnSheet): void {
  const first = sheet.sizes[0];
  if (first === undefined) throw new Error('That document has no pages to print.');
  applyPageSize(first);
  const notice = sheetNotice(sheet);
  if (notice !== null) useAppStore.getState().setNotice(notice, docId);
}

/** Drop the sheet, stop any prepare still running, and free the rasters. Safe to call twice. */
export function finishPrint(): void {
  generation += 1;
  removePageSize();
  for (const url of state.pages) URL.revokeObjectURL(url);
  publish(EMPTY);
}
