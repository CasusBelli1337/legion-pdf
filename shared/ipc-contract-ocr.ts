// #seam:ipc-contract
/** The `ocr:*` rows of the request/response map in `./ipc-contract.ts`. */

import type {
  BulkOcrOptions,
  BulkOcrPages,
  BulkOcrResult,
  OcrDetectResult,
  OcrOptions,
  OcrRunReceipt,
} from './types';

export interface IpcOcrContract {
  'ocr:detect': { request: [docId: string]; response: OcrDetectResult };
  'ocr:run': { request: [docId: string, options: OcrOptions]; response: OcrRunReceipt };
  'ocr:cancel': { request: [docId: string]; response: void };
  /**
   * OCR whole files off disk, none of them open in a tab. The result carries one
   * entry per input path, in request order, so a skipped file is visible rather
   * than absent. Progress streams on `ocr:progress`.
   */
  'ocr:bulk': {
    request: [paths: string[], options: BulkOcrOptions];
    response: BulkOcrResult;
  };
  /**
   * How many pages the chosen files hold together, so a run past the long-job
   * threshold can say so before it starts. A file that will not open counts 0;
   * the run itself reports it.
   */
  'ocr:bulkPages': { request: [paths: string[]]; response: BulkOcrPages };
  /** Stops the run after the file in flight; finished files keep their output. */
  'ocr:bulkCancel': { request: []; response: void };
}
