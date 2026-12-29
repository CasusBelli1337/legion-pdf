/// <reference types="node" />
/**
 * TEST SUPPORT ONLY — the whole layout pipeline under Node: pdfjs' legacy
 * build reads the page, the selection engine classifies it, and the extractor
 * builds the `PageLayout`s core/export consumes. Shared by the fixture test
 * and the Word fidelity suite so both grade the same code the app runs.
 */

import path from 'node:path';
import type { PageLayout } from '@shared/types';
import { createSelectCopyEngine } from '@renderer/features/select-copy/engine';
import { createPdfjsSource } from '@renderer/features/select-copy/pdfjs-source';
import { extractPageLayout } from './extract-page-layout';
import type { PageLike } from './extract-page-layout';
import { footNumberOf, rolesOf } from './page-roles';
import { drawRegionOf, type RenderablePage } from './region-raster';
import type { CanvasMaker } from './picture-canvas';
import { rasterizeImageObject } from './image-raster';

const ROOT = path.join(import.meta.dirname, '../../..');
const STANDARD_FONTS = path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/');
/** The JBIG2 and JPEG 2000 decoders: without them a scan's picture never arrives, as it does in the app. */
const WASM = path.join(ROOT, 'node_modules/pdfjs-dist/wasm/');

interface PdfJsLike {
  OPS: Readonly<Record<string, number>>;
  getDocument(parameters: {
    data: Uint8Array;
    useSystemFonts: boolean;
    standardFontDataUrl: string;
    wasmUrl: string;
    isOffscreenCanvasSupported: boolean;
  }): { promise: Promise<PdfJsDocument> };
}

export interface PdfJsDocument {
  numPages: number;
  getPage(page: number): Promise<unknown>;
  loadingTask: { destroy(): Promise<void> };
  canvasFactory: {
    create(
      width: number,
      height: number
    ): {
      context: CanvasRenderingContext2D;
      canvas: { toBuffer(format: 'image/png'): Uint8Array };
    };
    destroy(surface: { context: CanvasRenderingContext2D }): void;
  };
}

export async function pdfjs(): Promise<PdfJsLike> {
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLike;
}

export async function openBytes(bytes: Uint8Array): Promise<PdfJsDocument> {
  const { getDocument } = await pdfjs();
  // pdfjs takes the buffer with it; the caller's copy stays whole.
  return getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
    standardFontDataUrl: STANDARD_FONTS,
    wasmUrl: WASM,
    isOffscreenCanvasSupported: false,
  }).promise;
}

export function nodeCanvas(document: PdfJsDocument): CanvasMaker {
  return (width, height) => {
    const surface = document.canvasFactory.create(width, height);
    return {
      context: surface.context,
      png: async () => new Uint8Array(surface.canvas.toBuffer('image/png')),
      close: () => document.canvasFactory.destroy(surface),
    };
  };
}

export async function layoutsOf(bytes: Uint8Array): Promise<PageLayout[]> {
  const { OPS } = await pdfjs();
  const document = await openBytes(bytes);
  const make = nodeCanvas(document);
  try {
    const engine = createSelectCopyEngine(createPdfjsSource(document as never, 'fixture'));
    const layouts: PageLayout[] = [];
    for (let page = 1; page <= document.numPages; page += 1) {
      const classification = await engine.classifyPage(page);
      const pdfPage = (await document.getPage(page)) as PageLike & RenderablePage;
      layouts.push(
        await extractPageLayout(pdfPage, {
          page,
          ops: OPS as unknown as Readonly<Record<string, number>>,
          roles: rolesOf(classification),
          printedPageNumber: footNumberOf(classification),
          rasterize: (source) => rasterizeImageObject(source, make),
          drawRegion: drawRegionOf(pdfPage, make),
        })
      );
    }
    return layouts;
  } finally {
    await document.loadingTask.destroy();
  }
}
