/**
 * The OCR run: detect → rasterize → recognize → write the text layer.
 *
 * Everything the service touches is injected (raster round-trip, progress
 * emitter, temp root, binary resolution, the Tesseract runner), so the whole
 * orchestration is unit-testable in plain Node without Electron or a real
 * Tesseract install.
 */

import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { makeOwnedTempDir } from '../owned-temp';
import type {
  OcrDetectResult,
  OcrOptions,
  OcrRunDetail,
  OpResult,
  RasterAnnotations,
  RasterResponse,
} from '@shared/types';
import { pagesLeftOutMessage } from '@shared/size-limits';
import { detectTextLayer, writeTextLayer } from '@core/ocr';
import type { OcrPageWords, PixelBox } from '@core/ocr';
import {
  WAITING_FOR_MEMORY,
  tooLargeToFinish,
  tooLargeToStart,
  waitingForMemory,
} from '@shared/ocr-memory';
import type { MemoryHeldBy } from '@shared/ocr-memory';
import type { TesseractLocation } from './tesseract-binary';
import type { TesseractRunRequest } from './tesseract-cli';
import { runTesseractHocr } from './tesseract-cli';
import { checkedDpi, checkedLanguage, installedLanguages, listedLanguages } from './tesseract-args';
import { KeptPages } from './kept-pages';
import type { ReadPages } from './kept-pages';
import { ShortOfMemoryError, shortageFor } from './memory-gate';
import type { HeldMemory } from './memory-gate';
import { throwIfCancelled } from './pool';
import { readPages } from './read-pages';
import type { MachineFacts } from './worker-plan';

export interface OcrProgress {
  docId: string;
  phase: string;
  current: number;
  total: number;
  message?: string;
}

type RunOptions = OcrOptions & { revision?: number };

export interface OcrServiceDeps {
  requestRaster(request: {
    docId: string;
    revision?: number;
    page: number;
    dpi: number;
    annotations?: RasterAnnotations;
  }): Promise<RasterResponse>;
  emitProgress(progress: OcrProgress): void;
  locate(): TesseractLocation;
  /** Asked before the pages start, about once a second while they run, and before the write. */
  measureMachine(): Promise<MachineFacts>;
  /** Root for the per-run temp workspace; defaults to the OS temp directory. */
  tempRoot?: string;
  /** Injectable for tests; defaults to spawning the real binary. */
  runHocr?: (request: TesseractRunRequest) => Promise<string>;
  /** Injectable for tests; defaults to the .traineddata files beside the binary. */
  languagesAt?: (location: TesseractLocation) => string[] | null;
  /** The pages of this document the doc store found too large to draw; none when absent. */
  pagesTooLargeToDraw?: (docId: string) => readonly number[];
  /** Areas of a page's picture where no word may be written (redaction bars); none when absent. */
  keepClear?: (page: number) => readonly PixelBox[];
  /** True for an open document: pages read by a run that stopped are used by the next one. */
  keepsPages?: boolean;
  /** What the rest of the app holds, for a run that finds too little free; nothing when absent. */
  heldMemory?: HeldMemory;
  /** Time between two looks at the machine; injectable for tests. */
  measureEveryMs?: number;
}

const RECOGNIZING = 'Recognizing text';
const WRITING = 'Adding the searchable text';

/**
 * Tesseract's own opinion of each page, 0-100, averaged over the page's words.
 * The Word exporter shows it to the attorney ("94% average confidence") so a
 * badly recognised page is read with suspicion rather than trusted; a page with
 * no words (a proven-blank sheet) reports 0 rather than NaN.
 */
function meanConfidence(words: OcrPageWords['words']): number {
  if (words.length === 0) return 0;
  return words.reduce((total, word) => total + word.confidence, 0) / words.length;
}

/** The writer's detail, plus the confidence only the recognizer knows. */
function withConfidence(
  result: OpResult<OcrRunDetail>,
  recognized: readonly OcrPageWords[]
): OpResult<OcrRunDetail> {
  const byPage = new Map(recognized.map((page) => [page.page, page.words]));
  return {
    ...result,
    detail: {
      ...result.detail,
      confidencePerPage: result.detail.pagesOcred.map((page) =>
        meanConfidence(byPage.get(page) ?? [])
      ),
    },
  };
}

/**
 * The pages a run can really draw, and the ones it must leave out: a page too
 * large to draw cannot be pictured for recognition, and asking would fail the
 * whole run. Nothing to draw at all is said as the reason, not an empty run.
 */
function drawablePages(
  options: RunOptions,
  tooLarge: readonly number[]
): { options: RunOptions; leftOut: number[] } {
  const refused = new Set(tooLarge);
  const leftOut = options.pages.filter((page) => refused.has(page));
  if (leftOut.length === 0) return { options, leftOut };
  const pages = options.pages.filter((page) => !refused.has(page));
  if (pages.length === 0) throw new RangeError(pagesLeftOutMessage(leftOut) ?? '');
  return { options: { ...options, pages }, leftOut };
}

function withLeftOut(
  result: OpResult<OcrRunDetail>,
  leftOut: readonly number[]
): OpResult<OcrRunDetail> {
  if (leftOut.length === 0) return result;
  return { ...result, detail: { ...result.detail, pagesLeftOut: [...leftOut] } };
}

function assertOptions(options: OcrOptions, pageCount: number): void {
  if (options.pages.length === 0) {
    throw new RangeError('No pages were selected for text recognition.');
  }
  const outOfRange = options.pages.filter((page) => page < 1 || page > pageCount);
  if (outOfRange.length > 0) {
    throw new RangeError(
      `Pages ${outOfRange.join(', ')} are outside this ${pageCount}-page document.`
    );
  }
  checkedDpi(options.dpi);
  checkedLanguage(options.language, null);
}

export class OcrService {
  private readonly runs = new Map<string, AbortController>();
  private readonly kept = new KeptPages();

  constructor(private readonly deps: OcrServiceDeps) {}

  /** Which pages already carry a text layer, and which are pictures of words. */
  detect(bytes: Uint8Array): Promise<OcrDetectResult> {
    return detectTextLayer(bytes);
  }

  /** Abort a run: outstanding Tesseract processes are killed, the queue drains. */
  cancel(docId: string): void {
    this.runs.get(docId)?.abort();
  }

  async run(docId: string, bytes: Uint8Array, asked: RunOptions): Promise<OpResult<OcrRunDetail>> {
    const detected = await this.detect(bytes);
    assertOptions(asked, detected.pageCount);
    const { options, leftOut } = drawablePages(asked, this.deps.pagesTooLargeToDraw?.(docId) ?? []);
    if (this.runs.has(docId)) {
      throw new Error('Text recognition is already running on this document.');
    }
    const controller = new AbortController();
    this.runs.set(docId, controller);
    try {
      const recognized = await this.readAll(docId, bytes, options, controller.signal);
      // No count while the layer is written: the panel moves a bar with no number.
      this.report(docId, WRITING, 0, 0);
      const written = await writeTextLayer(bytes, recognized);
      this.kept.forget(bytes);
      return withLeftOut(withConfidence(written, recognized), leftOut);
    } finally {
      this.runs.delete(docId);
    }
  }

  /** Every page's words, with room to write them: refused up front, or stopped with a sentence. */
  private async readAll(
    docId: string,
    bytes: Uint8Array,
    options: RunOptions,
    signal: AbortSignal
  ): Promise<OcrPageWords[]> {
    const { measureMachine, measureEveryMs: lookAgainMs, keepsPages: kept = false } = this.deps;
    const total = options.pages.length;
    const read: ReadPages = kept ? this.kept.of(bytes, options) : new Map();
    const scan = { fileBytes: bytes.byteLength, pages: total };
    const gate = {
      ...{ measureMachine, lookAgainMs, signal, held: this.deps.heldMemory },
      onWait: (heldBy: MemoryHeldBy) =>
        this.report(docId, WAITING_FOR_MEMORY, 0, 0, waitingForMemory(heldBy)),
    };
    const isRead = (): boolean => options.pages.every((page) => read.has(page));

    if (!isRead()) {
      const shortage = await shortageFor(scan, gate);
      if (shortage !== null) throw new ShortOfMemoryError(tooLargeToStart(shortage));
      throwIfCancelled(signal);
    }
    const recognized = await this.recognize(docId, options, read, signal);
    const shortage = await shortageFor(scan, gate);
    if (shortage !== null) {
      throw new ShortOfMemoryError(tooLargeToFinish(shortage, { read: total, total, kept }));
    }
    throwIfCancelled(signal);
    return recognized;
  }

  private async recognize(
    docId: string,
    options: RunOptions,
    read: ReadPages,
    signal: AbortSignal
  ): Promise<OcrPageWords[]> {
    const { deps } = this;
    const location = deps.locate();
    const languagesAt =
      deps.languagesAt ??
      ((found) => installedLanguages(found.tessdataPrefix) ?? listedLanguages(found.command));
    // Only language data this installation really has: never a path.
    const language = checkedLanguage(options.language, languagesAt(location));
    const workspace = await makeOwnedTempDir(deps.tempRoot ?? tmpdir(), 'librarius-ocr-');
    const context = {
      docId,
      dpi: checkedDpi(options.dpi),
      language,
      workspace,
      location,
      requestRaster: (request: Parameters<OcrServiceDeps['requestRaster']>[0]) =>
        deps.requestRaster({ ...request, revision: options.revision }),
      runHocr: deps.runHocr ?? runTesseractHocr,
      keepClear: deps.keepClear,
    };
    try {
      return await readPages(
        {
          options,
          read,
          kept: deps.keepsPages ?? false,
          context,
          measureMachine: deps.measureMachine,
          replanMs: deps.measureEveryMs,
          report: (done, message) =>
            this.report(docId, RECOGNIZING, done, options.pages.length, message),
        },
        signal
      );
    } finally {
      await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private report(
    docId: string,
    phase: string,
    current: number,
    total: number,
    message?: string
  ): void {
    this.deps.emitProgress(
      message === undefined
        ? { docId, phase, current, total }
        : { docId, phase, current, total, message }
    );
  }
}
