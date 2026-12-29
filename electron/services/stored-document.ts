/** One open document as the main process keeps it, and what the window may see of it. */

import type { DocumentSession } from '@shared/types';
import type { PageFacts } from '@core/pdf-meta';
import type { DocumentHistory } from './doc-history';
import type { PageStep } from './page-ledger';

export interface StoredDocument extends PageFacts {
  /** Every change since it was opened, Undo and Redo included; `revision` is how many. */
  steps: PageStep[];
  id: string;
  filePath: string | null;
  fileName: string;
  bytes: Uint8Array;
  dirty: boolean;
  /** Undo/redo snapshots for this document only; dropped when it closes. */
  history: DocumentHistory;
  /**
   * The exact byte array last written to (or read from) disk. Undoing back onto
   * it makes the document clean again, so the attorney is not asked about
   * "unsaved changes" they have already stepped out of.
   */
  savedBytes: Uint8Array | null;
}

export function toSession(document: StoredDocument): DocumentSession {
  return {
    id: document.id,
    filePath: document.filePath,
    fileName: document.fileName,
    bytes: document.bytes,
    pageCount: document.pageCount,
    dirty: document.dirty,
    revision: document.steps.length,
    pagesTooLargeToDraw: document.pagesTooLargeToDraw,
  };
}
