/**
 * The OCR service surface the IPC lane wires up. One import point so the
 * main-process half of text recognition stays a single greppable list.
 */

export { BulkOcrRunner, bulkOutputPath } from './bulk-ocr';
export type { BulkOcrDeps } from './bulk-ocr';
export { readBurnedPages } from './burned-pages';
export type { BurnedPageDeps, ReadBack } from './burned-pages';
export { OcrService } from './ocr-service';
export type { OcrProgress, OcrServiceDeps } from './ocr-service';
export type { HeldMemory } from './memory-gate';
export { measureMachine } from './machine';
export { runPool, throwIfCancelled } from './pool';
export { MAX_OCR_WORKERS, planOcrWorkers } from './worker-plan';
export type { MachineFacts, OcrPlanFacts } from './worker-plan';
export { recognizePage } from './page-worker';
export type { PageJobContext } from './page-worker';
export { TESSERACT_BUNDLES, TesseractNotFoundError, resolveTesseract } from './tesseract-binary';
export type { ResolveTesseractOptions, TesseractLocation } from './tesseract-binary';
export {
  OcrCancelledError,
  TesseractFailedError,
  runTesseractHocr,
  tesseractArguments,
} from './tesseract-cli';
export type { SpawnFn, SpawnedProcess, TesseractRunRequest } from './tesseract-cli';
