/**
 * Main-side half of the rasterization round-trip. pdfjs needs a canvas, which
 * only the renderer has, so main-process pipelines (OCR, redaction) ask the
 * renderer for page rasters over `raster:request` / `raster:response`.
 *
 * Every page is drawn on the window's one main thread, so asking for more at
 * once finishes no sooner; it only holds more page bitmaps. A few are sent and
 * the rest wait here, off the clock. Of those sent, only the oldest is timed:
 * the others may still be waiting behind it. Each becomes the oldest in turn, so
 * a page that hangs always fails, and a page is never failed for its place in line.
 */

import { randomUUID } from 'node:crypto';
import { availableParallelism } from 'node:os';
import type { BrowserWindow } from 'electron';
import { PageNotReadyError } from '@shared/page-revision';
import { whenPageReady } from './page-ready';
import { IPC } from '@shared/ipc';
import { listen } from '../ipc/guard';
import type { RasterRequest, RasterResponse } from '@shared/types';

type PageRequest = Omit<RasterRequest, 'requestId'>;

interface RasterJob {
  request: PageRequest;
  resolve(response: RasterResponse): void;
  reject(error: Error): void;
}

export interface RasterBridgeOptions {
  /** How long the oldest page being drawn may take. */
  timeoutMs?: number;
  /** Pages sent to the window at once. */
  maxDrawing?: number;
}

/** A dense 11x17 scan on a slow, busy laptop takes many seconds; two minutes means stuck. */
const DEFAULT_TIMEOUT_MS = 120_000;

/** Half the cores, so a 4-core laptop draws two; more than four gains nothing. */
export function maxDrawingFor(cores: number): number {
  return Math.min(4, Math.max(1, Math.floor(cores / 2)));
}

export class MainRasterBridge {
  private readonly waiting: RasterJob[] = [];
  /** Sent to the window, oldest first (a Map keeps insertion order). */
  private readonly drawing = new Map<string, RasterJob>();
  private clock: { requestId: string; timer: NodeJS.Timeout } | null = null;
  private readonly getWindow: () => BrowserWindow | null;
  private readonly timeoutMs: number;
  private readonly maxDrawing: number;

  constructor(getWindow: () => BrowserWindow | null, options: RasterBridgeOptions = {}) {
    this.getWindow = getWindow;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxDrawing = options.maxDrawing ?? maxDrawingFor(availableParallelism());
    listen(IPC.raster.response, (response) => this.settle(response));
  }

  /** Resolves with PNG bytes for one page, or rejects loudly — never an empty raster. */
  request(request: PageRequest): Promise<RasterResponse> {
    return whenPageReady(() => this.ask(request));
  }

  private ask(request: PageRequest): Promise<RasterResponse> {
    return new Promise<RasterResponse>((resolve, reject) => {
      this.waiting.push({ request, resolve, reject });
      this.advance();
    });
  }

  /** Fills the free places from the line, then times whichever page is now the oldest. */
  private advance(): void {
    while (this.drawing.size < this.maxDrawing) {
      const job = this.waiting.shift();
      if (job === undefined) break;
      this.send(job);
    }
    this.timeOldest();
  }

  private send(job: RasterJob): void {
    const window = this.getWindow();
    if (window === null) {
      job.reject(new Error('No window is open to draw the page in.'));
      return;
    }
    const requestId = randomUUID();
    this.drawing.set(requestId, job);
    try {
      window.webContents.send(IPC.raster.request, {
        ...job.request,
        requestId,
      } satisfies RasterRequest);
    } catch (error) {
      this.drawing.delete(requestId);
      job.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private timeOldest(): void {
    const oldest = this.drawing.keys().next().value;
    if (this.clock?.requestId === oldest) return;
    if (this.clock !== null) clearTimeout(this.clock.timer);
    this.clock =
      oldest === undefined
        ? null
        : { requestId: oldest, timer: setTimeout(() => this.giveUpOn(oldest), this.timeoutMs) };
  }

  private giveUpOn(requestId: string): void {
    const job = this.finish(requestId);
    const seconds = Math.round(this.timeoutMs / 1000);
    job?.reject(
      new Error(`Page ${job.request.page} took too long to draw (over ${seconds} seconds).`)
    );
  }

  /** Takes a page off the drawing list and lets the next one in. */
  private finish(requestId: string): RasterJob | undefined {
    const job = this.drawing.get(requestId);
    if (job === undefined) return undefined;
    this.drawing.delete(requestId);
    this.advance();
    return job;
  }

  private settle(response: RasterResponse): void {
    const job = this.finish(response.requestId);
    if (job === undefined) return;
    if (response.revisionMismatch) {
      job.reject(new PageNotReadyError());
      return;
    }
    if (response.error !== undefined) {
      job.reject(new Error(response.error));
      return;
    }
    if (response.png === null || response.png.byteLength === 0) {
      job.reject(new Error('The page came back as an empty picture.'));
      return;
    }
    if (job.request.redaction !== undefined && response.frame === undefined) {
      job.reject(
        new Error(
          `The picture of page ${job.request.page} could not be verified, so nothing was changed.`
        )
      );
      return;
    }
    job.resolve(response);
  }
}
