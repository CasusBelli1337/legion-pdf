// #seam:ipc-contract
/**
 * LANE D (OCR) — detect text-layer gaps, run the bundled Tesseract worker pool,
 * cancel a run. Page rasters come from the renderer through
 * `context.requestRaster` (pdfjs owns the only canvas); page-level progress
 * streams on `ocr:progress` so the UI can show "Page 37 of 214".
 *
 * Detection runs HERE rather than in the renderer: `ocr:detect` carries only a
 * docId, and reading the content streams needs no canvas and no round-trip.
 */

import { existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { app } from 'electron';
import { IPC } from '@shared/ipc';
import { openRevision } from '@shared/page-revision';
import { countPages } from '@core/pdf-meta';
import type {
  BulkOcrOptions,
  BulkOcrPages,
  BulkOcrResult,
  OcrDetectResult,
  OcrOptions,
  OcrRunReceipt,
} from '@shared/types';
import { BulkOcrRunner, OcrService, measureMachine, resolveTesseract } from '../services/ocr';
import type { HeldMemory, OcrProgress, OcrServiceDeps, TesseractLocation } from '../services/ocr';
import { writeFileAtomic } from '../services/atomic-write';
import { devOverride } from '../services/dev-overrides';
import { heavyWork } from '../services/heavy-work';
import { NotGrantedError, pathGrants } from '../services/path-grants';
import { ADDS_ONLY } from '../services/page-ledger';
import { readPdfFile } from '../services/pdf-intake';
import type { IpcContext } from './context';
import { handle } from './guard';

function locateTesseract(): TesseractLocation {
  return resolveTesseract({
    platform: process.platform,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: app.getAppPath(),
    envPath: devOverride('LIBRARIUS_TESSERACT_PATH'),
    exists: existsSync,
  });
}

/** Every process of the app together, in bytes. Shared pages count more than once: an upper bound. */
function appMemoryBytes(): number {
  const kilobytes = app
    .getAppMetrics()
    .reduce((total, { memory }) => total + memory.workingSetSize, 0);
  return kilobytes * 1024;
}

function appMemory(): HeldMemory {
  return {
    heldBy: () => heavyWork.heldBy(),
    bytes: appMemoryBytes,
    setWaiting: (isWaiting) => heavyWork.setWaiting(isWaiting),
  };
}

/** Everything but the progress sink, which differs for a tab and for a bulk run. */
function serviceDeps(context: IpcContext): Omit<OcrServiceDeps, 'emitProgress'> {
  return {
    requestRaster: (request) => context.requestRaster(request),
    locate: locateTesseract,
    measureMachine,
    heldMemory: appMemory(),
    tempRoot: app.getPath('temp'),
    // The doc store's own survey of these very bytes: a tab and a bulk file alike.
    pagesTooLargeToDraw: (docId) => context.store.session(docId).pagesTooLargeToDraw ?? [],
  };
}

function createService(context: IpcContext): OcrService {
  return new OcrService({
    ...serviceDeps(context),
    keepsPages: true,
    emitProgress: (progress) => context.emitProgress(IPC.ocr.progress, progress),
  });
}

async function fileExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  );
}

/**
 * The bulk lane, wired to the same store, pool, and binary as a tab run — with
 * two deliberate differences: documents are ADOPTED rather than opened (a bulk
 * file is not a "recent file", and the attorney's recent list stays theirs), and
 * output is written straight to disk rather than through the store, for the same
 * reason. Page progress is re-labelled by the runner as "<file> — page N of M".
 */
export function createBulkRunner(context: IpcContext, service: OcrService): BulkOcrRunner {
  const runner: BulkOcrRunner = new BulkOcrRunner({
    // The same intake as opening a file: a password-protected court form is
    // decrypted here instead of failing inside the run.
    readFile: readPdfFile,
    adopt: async (bytes, fileName) => (await context.store.adopt(bytes, fileName)).id,
    closeDoc: (docId) => context.store.close(docId),
    detect: (bytes) => service.detect(bytes),
    // One service per file: its progress sink is that file's progress sink.
    runOcr: (docId, bytes, options, onProgress) => {
      const perFile = new OcrService({
        ...serviceDeps(context),
        heldMemory: {
          ...appMemory(),
          heldBy: () => (runner.isStopping ? null : heavyWork.heldBy()),
        },
        emitProgress: (progress: OcrProgress) => onProgress(progress),
      });
      return perFile.run(docId, bytes, options);
    },
    writeOutput: async (path, bytes) => {
      await writeFileAtomic(path, bytes);
    },
    exists: fileExists,
    emitProgress: (event) => context.emitProgress(IPC.ocr.progress, event),
  });
  return runner;
}

/**
 * The pages the chosen files hold together, for the heads-up before a long
 * bulk run. A file that will not open counts nothing here; the run itself
 * reports it in that file's row.
 */
export async function pagesAcross(
  paths: readonly string[],
  read: (path: string) => Promise<Uint8Array> = readPdfFile
): Promise<number> {
  let total = 0;
  for (const path of paths) {
    total += await read(path)
      .then(countPages)
      .catch(() => 0);
  }
  return total;
}

export function registerOcrHandlers(context: IpcContext): void {
  const service = createService(context);

  handle(IPC.ocr.detect, (_event, docId: string): Promise<OcrDetectResult> => {
    return service.detect(context.store.bytes(docId));
  });

  handle(
    IPC.ocr.run,
    async (_event, docId: string, options: OcrOptions): Promise<OcrRunReceipt> => {
      const source = context.store.session(docId);
      const isCurrent = context.store.currentVersion(docId);
      const { bytes, ...receipt } = await service.run(docId, source.bytes, {
        ...options,
        revision: openRevision(source),
      });
      if (!isCurrent()) throw new Error('The document changed. Please run text recognition again.');
      await context.store.setBytes(docId, bytes, undefined, undefined, undefined, ADDS_ONLY);
      return receipt;
    }
  );

  handle(IPC.ocr.cancel, (_event, docId: string): void => {
    service.cancel(docId);
  });

  const bulk = createBulkRunner(context, service);

  handle(
    IPC.ocr.bulk,
    async (_event, paths: string[], options: BulkOcrOptions): Promise<BulkOcrResult> => {
      const folder = options.outputDir;
      // An output grant can also be one file from a save dialog; only a folder will do here.
      if (folder !== undefined && !pathGrants.kindsOf(folder).includes('folder')) {
        throw new NotGrantedError();
      }
      const result = await bulk.run(paths, options);
      for (const file of result.files) {
        if (file.outputPath !== null) pathGrants.noteWritten(file.outputPath);
      }
      return result;
    }
  );

  handle(IPC.ocr.bulkPages, async (_event, paths: string[]): Promise<BulkOcrPages> => ({
    pages: await pagesAcross(paths),
  }));

  handle(IPC.ocr.bulkCancel, (): void => {
    bulk.cancel();
  });
}
