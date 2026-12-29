/**
 * Page → PNG, in the renderer, because pdfjs needs a canvas and only this zone
 * has one. Main-process pipelines (OCR, redaction) reach this over
 * `raster:request` / `raster:response` so screen and pipeline share one engine.
 */

import { rasterFrame } from '@shared/raster-frame';
import type { RasterAnnotations, RasterFrame, RasterRequest, RasterResponse } from '@shared/types';
import { bytesAtRevision, PageNotReadyError } from '@shared/page-revision';
import type { DocumentSession } from '@shared/types';
import type { Unsubscribe } from '@shared/bridge';
import { DetachedDocuments } from './detached-raster';
import { FIXED_SCALE, fixedScaleCanvas } from './fixed-scale';
import { AnnotationMode } from './pdfjs';
import type { PDFDocumentProxy } from './pdfjs';
import { printLayersOf } from './print-layers';
import { assertRasterPage, canvasSizeFor, dpiToScale } from './raster-geometry';
import { withOpenDocument } from './raster-lender';
import { cleanUpPage, startWithNotesHidden } from './shared-page';

export interface PageRaster {
  frame: RasterFrame;
  png: Uint8Array;
  widthPx: number;
  heightPx: number;
}

/** Sticky notes and the pop-up windows they open: never page content. */
const NOTE_SUBTYPES = new Set(['Text', 'Popup']);

type PdfPage = Awaited<ReturnType<PDFDocumentProxy['getPage']>>;

/** The layers the screen shows, or the layers that print (./print-layers.ts). */
export type RasterLayers = NonNullable<RasterRequest['layers']>;

const PDFJS_MODE = {
  none: AnnotationMode.DISABLE,
  all: AnnotationMode.ENABLE,
  // Hides each note through the document's annotation storage, which pdf.js
  // honours per annotation; highlights, stamps and filled-in form fields still
  // render exactly as on screen.
  'no-notes': AnnotationMode.ENABLE_STORAGE,
} as const satisfies Record<RasterAnnotations, number>;

async function noteIdsOn(pdfPage: PdfPage): Promise<string[]> {
  const annotations = (await pdfPage.getAnnotations()) as { id: string; subtype: string }[];
  return annotations.filter(({ subtype }) => NOTE_SUBTYPES.has(subtype)).map(({ id }) => id);
}

/** Rasterize one 1-based page at the given DPI. Throws rather than return empty. */
export function rasterizePage(
  bytes: Uint8Array,
  page: number,
  dpi: number,
  annotations: RasterAnnotations = 'all',
  layers: RasterLayers = 'screen'
): Promise<PageRaster> {
  return withOpenDocument(bytes, (document) =>
    renderPage(document, page, dpi, annotations, layers)
  );
}

type RenderParameters = Parameters<PdfPage['render']>[0];

async function drawPage(
  document: PDFDocumentProxy,
  pdfPage: PdfPage,
  annotations: RasterAnnotations,
  parameters: RenderParameters
): Promise<void> {
  const start = () =>
    pdfPage.render({
      ...parameters,
      ...FIXED_SCALE,
      annotationMode: PDFJS_MODE[annotations],
    });
  const task =
    annotations === 'no-notes'
      ? startWithNotesHidden(document.annotationStorage, await noteIdsOn(pdfPage), start)
      : start();
  await task.promise;
}

async function renderPage(
  document: PDFDocumentProxy,
  page: number,
  dpi: number,
  annotations: RasterAnnotations,
  layers: RasterLayers = 'screen'
): Promise<PageRaster> {
  assertRasterPage(page, document.numPages);
  const pdfPage = await document.getPage(page);
  const viewport = pdfPage.getViewport({ scale: dpiToScale(dpi) });
  const { widthPx, heightPx } = canvasSizeFor(viewport.width, viewport.height);
  const surface = fixedScaleCanvas(widthPx, heightPx);
  if (surface === null) throw new Error('The browser refused a 2D canvas context.');
  const { canvas, context } = surface;

  // pdfjs renders into the context when `canvas` is explicitly null.
  await drawPage(document, pdfPage, annotations, {
    canvas: null,
    canvasContext: context,
    viewport,
    ...(layers === 'print' ? { optionalContentConfigPromise: printLayersOf(document) } : {}),
  });

  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const png = new Uint8Array(await blob.arrayBuffer());
  // pdf.js keeps a drawn page's decoded pictures and instructions until told to
  // let go; a run over hundreds of pages would otherwise hold them all.
  cleanUpPage(pdfPage);
  canvas.width = 0;
  canvas.height = 0;
  if (png.byteLength === 0) throw new Error(`Page ${page} came out as an empty picture.`);
  return { png, widthPx, heightPx, frame: rasterFrame(pdfPage, viewport) };
}

/**
 * A tab's bytes are already here; anything else is a document main opened
 * without a tab (bulk OCR), whose bytes are fetched back over `file:read`.
 */
async function answer(
  request: RasterRequest,
  getSession: (docId: string) => DocumentSession | undefined,
  detached: DetachedDocuments
): Promise<RasterResponse> {
  const session = request.redaction ? undefined : getSession(request.docId);
  const annotations = request.annotations ?? 'all';
  const { page, dpi, layers } = request;
  const raster =
    session === undefined
      ? await renderPage(
          await detached.open(request.docId, request.redaction ?? request.revision),
          page,
          dpi,
          annotations,
          layers
        )
      : await rasterizePage(
          bytesAtRevision(session, request.revision),
          page,
          dpi,
          annotations,
          layers
        );
  const { frame, ...image } = raster;
  return { requestId: request.requestId, ...image, ...(request.redaction ? { frame } : {}) };
}

/**
 * Wire the renderer half of the raster round-trip. Call once at app start;
 * the returned function unsubscribes and drops any detached document.
 */
export function registerRasterResponder(
  getSession: (docId: string) => DocumentSession | undefined
): Unsubscribe {
  const detached = new DetachedDocuments();
  const unsubscribe = window.librarius.raster.onRequest((request) => {
    if (request.forget) {
      void detached.forget(request.docId);
      return;
    }
    void answer(request, getSession, detached)
      .catch((error: unknown) => ({
        requestId: request.requestId,
        png: null,
        widthPx: 0,
        heightPx: 0,
        ...(error instanceof PageNotReadyError ? { revisionMismatch: true } : {}),
        error: error instanceof Error ? error.message : String(error),
      }))
      .then((response) => window.librarius.raster.respond(response));
  });
  return () => {
    unsubscribe();
    void detached.dispose();
  };
}
