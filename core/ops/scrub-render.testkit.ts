/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * The render test's drawing port on a Node canvas: pdf.js (the same engine the
 * app draws with) painting into @napi-rs/canvas, the canvas pdf.js itself
 * loads under Node. The app's own port goes through the renderer window
 * (electron/services/hidden-render.ts); the arithmetic on the pictures is the
 * same code either way.
 */

import { rasterFrame } from '@shared/raster-frame';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PagePicture } from './scrub-render-pixels';
import type { DrawnFile, DrawnFor, DrawnWith, RenderPort } from './scrub-render-port';

const ASSETS = `${pathToFileURL(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))).href}/`;

type Loaded = Awaited<ReturnType<typeof getDocument>['promise']>;

/** The app's src/lib/print-layers.ts, for a Node canvas: the screen's drawing with the print layer states. */
async function printLayersOf(document: Loaded) {
  const config = await document.getOptionalContentConfig({ intent: 'display' });
  const print = await document.getOptionalContentConfig({ intent: 'print' });
  for (const [id, group] of print as Iterable<[string, { visible: boolean }]>) {
    config.setVisibility(id, group.visible, false);
  }
  return config;
}

/**
 * The page's pixels as straight RGBA. `getImageData` on this canvas is the slow
 * part of a drawing, not the drawing: about 2 s for one page at proof size on a
 * quiet machine and over 10 s on a busy one, which is what made the render
 * tests time out under load. The canvas's own buffer is the same RGBA in a
 * few milliseconds, but premultiplied by alpha; pdf.js paints every page on
 * white, so a page is opaque and the two are the same bytes (proved in
 * scrub-render.testkit.test.ts). A picture with any see-through pixel still
 * goes the exact, slow way.
 */
export function samplesOf(
  canvas: Canvas,
  context: SKRSContext2D,
  widthPx: number,
  heightPx: number
): Uint8Array {
  const raw = canvas.data();
  for (let alpha = 3; alpha < raw.length; alpha += 4) {
    if (raw[alpha] !== 255) {
      const { data } = context.getImageData(0, 0, widthPx, heightPx);
      return new Uint8Array(data.buffer.slice(0));
    }
  }
  return new Uint8Array(raw);
}

async function pictureOf(
  document: Loaded,
  pageNumber: number,
  dpi: number,
  annotations: DrawnWith,
  layers: DrawnFor
): Promise<PagePicture> {
  const page = await document.getPage(pageNumber);
  const viewport = page.getViewport({ scale: dpi / 72 });
  const widthPx = Math.max(1, Math.ceil(viewport.width));
  const heightPx = Math.max(1, Math.ceil(viewport.height));
  const canvas = createCanvas(widthPx, heightPx);
  const context = canvas.getContext('2d');
  await page.render({
    canvas: null,
    // The Node canvas context stands in for the DOM one pdf.js names in its types.
    canvasContext: context as never,
    viewport,
    annotationMode: annotations === 'none' ? AnnotationMode.DISABLE : AnnotationMode.ENABLE,
    ...(layers === 'print' ? { optionalContentConfigPromise: printLayersOf(document) } : {}),
  }).promise;
  return {
    frame: rasterFrame(page, viewport),
    widthPx,
    heightPx,
    channels: 4,
    samples: samplesOf(canvas, context, widthPx, heightPx),
  };
}

/** How many pictures every port made from here has drawn: what a test of "nothing was drawn" reads. */
export const drawn = { pictures: 0, files: 0 };

export const nodeRenderPort: RenderPort = {
  open: async (bytes: Uint8Array): Promise<DrawnFile> => {
    drawn.files += 1;
    const document = await getDocument({
      data: new Uint8Array(bytes),
      cMapUrl: `${ASSETS}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${ASSETS}standard_fonts/`,
      wasmUrl: `${ASSETS}wasm/`,
      verbosity: 0,
    }).promise;
    return {
      picture: (page, dpi, annotations, layers = 'screen') => {
        drawn.pictures += 1;
        return pictureOf(document, page, dpi, annotations, layers);
      },
      close: async () => {
        await document.loadingTask.destroy();
      },
    };
  },
};
