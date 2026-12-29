/**
 * The renderer half of `layout:request` / `layout:response`, the same shape as
 * the raster round-trip (lib/rasterize.ts). Main asks for a page's layout by
 * document id; this finds the pdfjs document (the open tab's, or one loaded
 * from the store for a document with no tab), classifies the page with the
 * selection engine so headers, footers, and line numbers are already known,
 * and answers with the layout — or with a plain-English error, never silence.
 */

import { OPS } from 'pdfjs-dist';
import type { LayoutRequest, LayoutResponse } from '@shared/types';
import { bytesAtRevision, PageNotReadyError } from '@shared/page-revision';
import type { DocumentSession } from '@shared/types';
import type { Unsubscribe } from '@shared/bridge';
import { acquireDocument, releaseDocument } from '@renderer/components/viewer';
import { engineForDocument } from '@renderer/features/select-copy';
import { DetachedDocuments } from '../detached-raster';
import type { PDFDocumentProxy } from '../pdfjs';
import { readingPage } from '../shared-page';
import { extractPageLayout } from './extract-page-layout';
import type { PageLike } from './extract-page-layout';
import { measureImageObject, rasterizeImageObject } from './image-raster';
import { footNumberOf, rolesOf } from './page-roles';
import { drawRegionOf, measureRegionOf } from './region-raster';
import type { RenderablePage } from './region-raster';

async function layoutOf(document: PDFDocumentProxy, request: LayoutRequest) {
  const engine = engineForDocument(document, request.docId);
  const classification = await engine.classifyPage(request.page);
  const pdfPage = await document.getPage(request.page);
  const page = pdfPage as unknown as PageLike;
  const drawable = pdfPage as unknown as RenderablePage;
  return readingPage(pdfPage, () =>
    extractPageLayout(page, {
      page: request.page,
      ops: OPS as unknown as Readonly<Record<string, number>>,
      roles: rolesOf(classification),
      printedPageNumber: footNumberOf(classification),
      rasterize: request.pictures === false ? measureImageObject : rasterizeImageObject,
      drawRegion: request.pictures === false ? measureRegionOf(drawable) : drawRegionOf(drawable),
    })
  );
}

async function answer(
  request: LayoutRequest,
  getSession: (docId: string) => DocumentSession | undefined,
  detached: DetachedDocuments
): Promise<LayoutResponse> {
  const session = getSession(request.docId);
  if (session === undefined) {
    const layout = await layoutOf(await detached.open(request.docId, request.revision), request);
    return { requestId: request.requestId, layout };
  }
  const bytes = bytesAtRevision(session, request.revision);
  const document = await acquireDocument(bytes);
  try {
    return { requestId: request.requestId, layout: await layoutOf(document, request) };
  } finally {
    releaseDocument(bytes);
  }
}

/** Wire the renderer half. Call once at app start; the result unsubscribes. */
export function registerLayoutResponder(
  getSession: (docId: string) => DocumentSession | undefined
): Unsubscribe {
  const detached = new DetachedDocuments();
  const unsubscribe = window.librarius.layout.onRequest((request) => {
    void answer(request, getSession, detached)
      .catch((error: unknown) => ({
        requestId: request.requestId,
        layout: null,
        ...(error instanceof PageNotReadyError ? { revisionMismatch: true } : {}),
        error: error instanceof Error ? error.message : String(error),
      }))
      .then((response) => window.librarius.layout.respond(response));
  });
  return () => {
    unsubscribe();
    void detached.dispose();
  };
}
