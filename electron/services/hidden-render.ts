/**
 * The render test's way to a canvas. core/ops/scrub-render-test.ts decides
 * what to draw; drawing happens where every other page picture in the app is
 * made: the renderer's pdf.js, over the raster bridge. No second renderer.
 *
 * A file to draw is put in the main-process store without a tab (as the Word
 * export does with a recognized copy), drawn page by page by docId, and
 * dropped again whatever happens.
 *
 * One look or removal runs per document at a time; `cancel` aborts it between
 * pages. Nothing is written to the document until the whole run has
 * succeeded, so a cancelled run leaves the file untouched.
 */

import { IPC } from '@shared/ipc';
import type { BrowserWindow } from 'electron';
import { loadPdf } from '@core/ops/pdf-io';
import { bookOf } from '@core/ops/scrub-render-book';
import {
  RenderCancelledError,
  type DrawnFile,
  type RenderPort,
  type RenderRun,
} from '@core/ops/scrub-render-port';
import { renderTest } from '@core/ops/scrub-render-test';
import type { HiddenCheck } from '@core/ops/scrub-text';
import { decodePng } from '@core/redact/png-decode';
import type { RasterRequest, RasterResponse } from '@shared/types';

/** Page-level progress for the document being checked. */
export type Reporter = (docId: string, phase: string, current: number, total: number) => void;

export interface HiddenRenderDeps {
  adopt(bytes: Uint8Array, fileName: string): Promise<{ id: string }>;
  close(docId: string): void;
  requestRaster(request: Omit<RasterRequest, 'requestId'>): Promise<RasterResponse>;
  report: Reporter;
}

/** The store's name for a file adopted only to be drawn; never shown. */
const DRAWN_NAME = 'render-test.pdf';

function portOf(deps: HiddenRenderDeps): RenderPort {
  return {
    open: async (bytes): Promise<DrawnFile> => {
      const { id } = await deps.adopt(bytes, DRAWN_NAME);
      return {
        picture: async (page, dpi, annotations, layers = 'screen') => {
          const raster = await deps.requestRaster({ docId: id, page, dpi, annotations, layers });
          if (raster.png === null) throw new Error(`Page ${page} could not be drawn.`);
          return decodePng(raster.png);
        },
        close: () => {
          deps.close(id);
          return Promise.resolve();
        },
      };
    },
  };
}

export class HiddenRender {
  private readonly running = new Map<string, AbortController>();
  private readonly port: RenderPort;

  constructor(private readonly deps: HiddenRenderDeps) {
    this.port = portOf(deps);
  }

  /** Aborts the look or removal running on a document, if one is. */
  cancel(docId: string): void {
    this.running.get(docId)?.abort();
  }

  /**
   * Runs `work` with a check that draws pages for `docId`. `bytes` are the
   * document's bytes as they are now: what drawing finds is filed under them,
   * so an export or a copy of the same bytes reads the same answer.
   */
  async with<T>(
    docId: string,
    bytes: Uint8Array,
    work: (check: HiddenCheck) => Promise<T>,
    report: Reporter = this.deps.report
  ): Promise<T> {
    this.running.get(docId)?.abort();
    const abort = new AbortController();
    this.running.set(docId, abort);
    const run: RenderRun = {
      port: this.port,
      signal: abort.signal,
      onProgress: (current, total, phase) => report(docId, phase, current, total),
    };
    try {
      return await work({ book: bookOf(bytes), run, scope: 'all' });
    } finally {
      if (this.running.get(docId) === abort) this.running.delete(docId);
    }
  }
}

/** Documents up to this many pages get the thorough look before a text export, unasked: it takes seconds. */
export const EXPORT_LOOK_PAGES = 100;

export const QUICK_CHECK_NOTE =
  'Hidden text was checked the quick way. For a thorough check, run Remove hidden information first.';

/**
 * Before Export to Word or text: the same look Remove hidden information
 * takes, so text nobody can see is left out by what drawing the pages showed
 * and not only by the file's instructions. Run unasked for a document of up
 * to EXPORT_LOOK_PAGES pages; skipped when those bytes were already looked at.
 * A look that cannot run is not an export that cannot run: the export goes on
 * the quick way and says so. Cancel stops both.
 */
export async function lookBeforeExport(
  hidden: HiddenRender,
  docId: string,
  bytes: Uint8Array,
  pageCount: number,
  report: Reporter
): Promise<void> {
  if (pageCount > EXPORT_LOOK_PAGES || bookOf(bytes).thorough) return;
  try {
    await hidden.with(
      docId,
      bytes,
      async (check) => {
        if (check.run !== undefined) await renderTest(await loadPdf(bytes), check.book, check.run);
      },
      report
    );
  } catch (error) {
    if (isCancelled(error)) throw error;
  }
}

/** The receipt's sentence when the exported text was not checked by drawing the pages; null when it was. */
export function quickCheckNote(bytes: Uint8Array): string | null {
  return bookOf(bytes).thorough ? null : QUICK_CHECK_NOTE;
}

/** True for the error a cancelled run ends with: the caller says "stopped", not "failed". */
export function isCancelled(error: unknown): boolean {
  return error instanceof RenderCancelledError;
}

/** What the service needs of the app: the store, the raster bridge, and a way to report. */
export interface HiddenRenderHost {
  getWindow(): BrowserWindow | null;
  store: {
    openDrawing(bytes: Uint8Array, fileName: string): Promise<{ id: string }>;
    close(docId: string): void;
  };
  requestRaster(request: Omit<RasterRequest, 'requestId'>): Promise<RasterResponse>;
}

const SERVICES = new WeakMap<object, HiddenRender>();

/**
 * The one service of an app: the look, the removal and an export's look share
 * it, so a second run on a document stops the first and Cancel finds whichever
 * is running.
 */
export function hiddenRenderOf(host: HiddenRenderHost, report: Reporter): HiddenRender {
  const known = SERVICES.get(host);
  if (known !== undefined) return known;
  const made = new HiddenRender({
    adopt: (bytes, fileName) => host.store.openDrawing(bytes, fileName),
    close: (docId) => closeDrawing(host, docId),
    requestRaster: (request) => host.requestRaster(request),
    report,
  });
  SERVICES.set(host, made);
  return made;
}

/** Release the window's detached pdf.js copy even if it never receives another job. */
export function forgetDrawing(host: HiddenRenderHost, docId: string): void {
  const window = host.getWindow();
  if (window && !window.isDestroyed())
    window.webContents.send(IPC.raster.request, {
      forget: true,
      docId,
      requestId: docId,
      page: 0,
      dpi: 0,
    } satisfies RasterRequest);
}

export function closeDrawing(host: HiddenRenderHost, docId: string): void {
  host.store.close(docId);
  forgetDrawing(host, docId);
}
