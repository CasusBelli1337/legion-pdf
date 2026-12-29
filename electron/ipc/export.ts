// #seam:ipc-contract
/**
 * LANE L (export) — the document as page images, a multi-page TIFF, plain text,
 * or a Word file.
 *
 * This file is deliberately thin. It supplies the things the exporters cannot
 * reach on their own — page rasters (the renderer owns the canvas), Electron's
 * JPEG encoder, pdfjs for text, local Tesseract, the document store, and the
 * disk — and hands everything else to `ExportRunner` and `exportPlan`, both of
 * which are unit-tested without Electron at all.
 */

import { existsSync } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { app, nativeImage } from 'electron';
import { exportFormatInfo } from '@shared/export-formats';
import { IPC } from '@shared/ipc';
import { openRevision } from '@shared/page-revision';
import type {
  ExportFormat,
  ExportOptions,
  ExportPlan,
  ExportResult,
  OcrRunDetail,
  OpResult,
} from '@shared/types';
import { writeFileAtomic } from '../services/atomic-write';
import { devOverride } from '../services/dev-overrides';
import { NotGrantedError, pathGrants } from '../services/path-grants';
import { extensionOf } from '../services/safe-file-names';
import { chooseExportOutput } from '../services/native-dialogs';
import {
  DocumentChangedError,
  ExportRunner,
  exportPlan,
  openPdfText,
  rememberedLayout,
  requireOutputFolder,
  resolvePages,
} from '../services/export';
import type { ExporterContext, PageRaster } from '../services/export';
import { OcrService, measureMachine, resolveTesseract } from '../services/ocr';
import type { TesseractLocation } from '../services/ocr';
import {
  hiddenRenderOf,
  lookBeforeExport,
  quickCheckNote,
  type HiddenRender,
} from '../services/hidden-render';
import type { IpcContext } from './context';
import { handle } from './guard';

/** What the Word exporter recognizes a scanned page at. Same as the OCR panel. */
const SCAN_DPI = 300;
const SCAN_LANGUAGE = 'eng';

/** An empty raster is a page that was never drawn — never a page to write out. */
async function rasterThrough(
  context: IpcContext,
  request: Parameters<ExporterContext['requestRaster']>[0]
): Promise<PageRaster> {
  const response = await context.requestRaster(request);
  if (response.png === null || response.png.byteLength === 0) {
    throw new Error(`Page ${request.page} could not be turned into an image. Nothing was saved.`);
  }
  return { png: response.png, widthPx: response.widthPx, heightPx: response.heightPx };
}

function toJpeg(png: Uint8Array, quality: number): Uint8Array {
  const image = nativeImage.createFromBuffer(Buffer.from(png));
  if (image.isEmpty()) throw new Error('The page image could not be read back as a JPEG.');
  const jpeg = image.toJPEG(quality);
  if (jpeg.byteLength === 0) throw new Error('Saving the page as a JPEG produced no data.');
  return new Uint8Array(jpeg);
}

/** Same atomic write every save uses, with the export panel's own remedies. */
async function writeExportFile(path: string, bytes: Uint8Array): Promise<void> {
  await writeFileAtomic(path, bytes, 'export');
}

/** The bundled binary, resolved the same way `electron/ipc/ocr.ts` resolves it. */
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

/**
 * One OCR service per export, so its progress goes to THAT export's readout
 * rather than the OCR panel's. The document's own bytes are never replaced:
 * the recognized copy is adopted by the exporter and dropped again.
 */
function recognizeText(
  context: IpcContext,
  docId: string,
  bytes: Uint8Array,
  pages: readonly number[],
  onProgress: (current: number, total: number) => void,
  revision?: number
): Promise<OpResult<OcrRunDetail>> {
  const service = new OcrService({
    requestRaster: (request) => context.requestRaster(request),
    locate: locateTesseract,
    measureMachine,
    tempRoot: app.getPath('temp'),
    emitProgress: (progress) => onProgress(progress.current, progress.total),
  });
  return service.run(docId, bytes, {
    pages: [...pages],
    language: SCAN_LANGUAGE,
    dpi: SCAN_DPI,
    revision,
  });
}

function exporterContext(context: IpcContext): ExporterContext {
  return {
    requestRaster: (request) => rasterThrough(context, request),
    requestLayout: (request) =>
      context.requestLayout({
        ...request,
        // The recognized copy has its own id and revision, independent of the open tab.
        revision: request.revision ?? openRevision(context.store.session(request.docId)),
      }),
    recognizeText: (...args) => recognizeText(context, ...args),
    adopt: async (bytes, fileName) => (await context.store.adopt(bytes, fileName)).id,
    closeDoc: (docId) => context.store.close(docId),
    toJpeg,
    openText: openPdfText,
    writeFile: writeExportFile,
    exists: (path) =>
      access(path).then(
        () => true,
        () => false
      ),
  };
}

function planFor(context: IpcContext, docId: string, options: ExportOptions): Promise<ExportPlan> {
  const session = context.store.session(docId);
  const { bytes, pageCount } = session;
  const revision = openRevision(session);
  return exportPlan({
    format: options.format,
    pages: resolvePages(options.pages, pageCount),
    bytes,
    requestLayout: (page) =>
      rememberedLayout(
        bytes,
        page,
        async (asked) =>
          (await context.requestLayout({ docId, revision, page: asked, pictures: false })).layout
      ),
  });
}

/**
 * The guard has already proved `outputPath` is a place the attorney chose; this
 * proves it is the right KIND of place for the format – a folder for per-page
 * pictures, or a file whose extension is the format's own.
 */
function assertOutputFits(options: ExportOptions): void {
  const info = exportFormatInfo(options.format);
  const kinds = pathGrants.kindsOf(options.outputPath);
  const fits =
    info.output === 'folder'
      ? kinds.includes('folder')
      : kinds.includes('saveFile') && extensionOf(options.outputPath) === info.extension;
  if (!fits) throw new NotGrantedError();
}

/** Formats that carry the document's words out: the ones hidden text could leave by. */
const CARRIES_TEXT: ReadonlySet<ExportFormat> = new Set<ExportFormat>(['docx', 'txt']);

function hiddenFor(context: IpcContext): HiddenRender {
  return hiddenRenderOf(context, (docId, phase, current, total) =>
    context.emitProgress(IPC.export.progress, { docId, phase, current, total })
  );
}

/** The thorough look before the words leave, for a document small enough that it takes seconds. */
async function looked(context: IpcContext, docId: string, options: ExportOptions): Promise<void> {
  if (!CARRIES_TEXT.has(options.format)) return;
  const { pageCount } = context.store.session(docId);
  await lookBeforeExport(
    hiddenFor(context),
    docId,
    context.store.bytes(docId),
    pageCount,
    (id, phase, current, total) =>
      context.emitProgress(IPC.export.progress, { docId: id, phase, current, total })
  );
}

function withCheckNote(
  context: IpcContext,
  docId: string,
  options: ExportOptions,
  result: ExportResult
): ExportResult {
  const note = CARRIES_TEXT.has(options.format) ? quickCheckNote(context.store.bytes(docId)) : null;
  return note === null ? result : { ...result, notes: [...result.notes, note] };
}

export function registerExportHandlers(context: IpcContext): void {
  const runner = new ExportRunner({
    context: exporterContext(context),
    bytesOf: (docId) => context.store.bytes(docId),
    fileNameOf: (docId) => context.store.session(docId).fileName,
    pageCountOf: (docId) => context.store.session(docId).pageCount,
    revisionOf: (docId) => openRevision(context.store.session(docId)),
    currentVersion: (docId) => context.store.currentVersion(docId),
    emitProgress: (event) => context.emitProgress(IPC.export.progress, event),
    sizeOf: async (path) => (await stat(path)).size,
  });

  handle(
    IPC.export.chooseOutput,
    (_event, format: ExportFormat, suggestedName: string): Promise<string | null> =>
      chooseExportOutput(context.getWindow(), format, suggestedName)
  );

  handle(IPC.export.plan, (_event, docId: string, options: ExportOptions): Promise<ExportPlan> =>
    planFor(context, docId, options)
  );

  handle(
    IPC.export.run,
    async (_event, docId: string, options: ExportOptions): Promise<ExportResult> => {
      assertOutputFits(options);
      const isCurrent = context.store.currentVersion(docId);
      await requireOutputFolder(options);
      await looked(context, docId, options);
      if (!isCurrent()) throw new DocumentChangedError();
      const result = await runner.run(docId, options);
      for (const file of result.files) pathGrants.noteWritten(file);
      return withCheckNote(context, docId, options, result);
    }
  );

  handle(IPC.export.cancel, (_event, docId: string): void => {
    hiddenFor(context).cancel(docId);
    runner.cancel(docId);
  });
}
