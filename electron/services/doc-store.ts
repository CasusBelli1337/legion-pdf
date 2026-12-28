/**
 * The main-process byte store: single source of truth for every open document.
 * The renderer holds a structured-clone copy for pdfjs; every mutation lands
 * here first. No Electron APIs — paths and helpers are injected so this is
 * fully unit-testable in plain Node.
 */

import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type {
  DocumentSession,
  DocumentSummary,
  OpenFileOptions,
  OpenedDocument,
  PageMap,
  PageMove,
  RecentFile,
  SaveResult,
  UndoResult,
  UndoState,
} from '@shared/types';
import { readPageFacts, type PageFacts } from '@core/pdf-meta';
import { isPdfPath } from '@shared/convert-inputs';
import { writeFileAtomic } from './atomic-write';
import type { ConvertedFile } from './convert';
import { invertPageMap } from '@core/ops/page-map';
import { DocumentHistory } from './doc-history';
import { moveAcross } from './page-moves';
import { readPdfForOpen, type IntakePdf } from './pdf-intake';
import { pathGrants } from './path-grants';
import { RecentFilesStore } from './recent-files';
import { settleSignatures } from './signed-docs';

type ConvertFile = (filePath: string, options?: OpenFileOptions) => Promise<ConvertedFile>;

export interface DocStoreOptions {
  /** Absolute path of the recent-files JSON (userData in production). */
  recentFilePath: string;
  maxRecent?: number;
  /** Injectable for tests; defaults to the pdf-lib page counter and survey in core/. */
  readPageFacts?: (bytes: Uint8Array) => Promise<PageFacts>;
  /** Injectable for tests; defaults to the decrypting reader in pdf-intake. */
  readPdf?: (filePath: string) => Promise<IntakePdf>;
  /** Injectable for tests; defaults to the convert service (Word, pictures, text). */
  convertFile?: ConvertFile;
  /** Injectable for tests; defaults to removing signatures an edit made stale. */
  settleSignatures?: typeof settleSignatures;
  /**
   * Told whenever a change renumbers a document's pages (`#seam:page-moves`),
   * so anything pinned to a page number in the window can follow or be dropped.
   */
  onPagesMoved?: (docId: string, move: PageMove) => void;
}

/**
 * Lazily imported: the convert service reaches Electron (BrowserWindow,
 * nativeImage) for some file types, and the PDF path through this store has to
 * stay runnable in plain Node.
 */
async function convertWithService(
  filePath: string,
  options?: OpenFileOptions
): Promise<ConvertedFile> {
  const { convertToPdf } = await import('./convert');
  return convertToPdf(filePath, options);
}

interface StoredDocument extends PageFacts {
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

/** Thrown when a docId is not in the store — always a caller bug, never silent. */
export class UnknownDocumentError extends Error {
  readonly code = 'UNKNOWN_DOCUMENT';
  constructor(docId: string) {
    super(`No open document with id ${docId}.`);
    this.name = 'UnknownDocumentError';
  }
}

export class DocStore {
  private readonly documents = new Map<string, StoredDocument>();
  private readonly recentFiles: RecentFilesStore;
  private readonly readFacts: (bytes: Uint8Array) => Promise<PageFacts>;
  private readonly readPdf: (filePath: string) => Promise<IntakePdf>;
  private readonly convertFile: ConvertFile;
  private readonly settleSignatures: typeof settleSignatures;
  private readonly onPagesMoved: DocStoreOptions['onPagesMoved'];

  constructor(options: DocStoreOptions) {
    this.recentFiles = new RecentFilesStore(options.recentFilePath, options.maxRecent);
    this.readFacts = options.readPageFacts ?? readPageFacts;
    this.readPdf = options.readPdf ?? readPdfForOpen;
    this.convertFile = options.convertFile ?? convertWithService;
    this.settleSignatures = options.settleSignatures ?? settleSignatures;
    this.onPagesMoved = options.onPagesMoved;
  }

  /**
   * Reads a PDF off disk into the store and records it as recently opened.
   * Encrypted files arrive decrypted (see pdf-intake); the document is still
   * clean — nothing the attorney can see has changed. But decrypting rewrote
   * the file, so a digital signature in it no longer holds: it is taken out
   * and remembered as removed, and Save asks before writing over the signed
   * file, exactly as after an edit.
   */
  async openFile(filePath: string, options?: OpenFileOptions): Promise<OpenedDocument> {
    // Before any engine touches it: only a file the attorney chose is opened.
    pathGrants.assertMayRead(filePath);
    if (!isPdfPath(filePath)) return this.openConverted(filePath, options);
    const read = await this.readPdf(filePath);
    pathGrants.noteDocumentFile(filePath);
    const bytes = read.decrypted ? await this.settleSignatures(read.bytes, null, true) : read.bytes;
    const document: StoredDocument = {
      id: randomUUID(),
      filePath,
      fileName: basename(filePath),
      bytes,
      ...(await this.readFacts(bytes)),
      dirty: false,
      history: new DocumentHistory(),
      savedBytes: bytes,
    };
    this.documents.set(document.id, document);
    this.recentFiles.record(filePath);
    return toSession(document);
  }

  /**
   * A Word document, a picture, a spreadsheet: converted in the main process and
   * adopted as an UNSAVED document called letter.pdf. `filePath` stays null on
   * purpose, so Save raises Save As and the attorney's original letter.docx can
   * never be written over by a PDF.
   */
  private async openConverted(
    filePath: string,
    options?: OpenFileOptions
  ): Promise<OpenedDocument> {
    const converted = await this.convertFile(filePath, options);
    const session = await this.adopt(converted.bytes, converted.fileName);
    this.recentFiles.record(filePath);
    return {
      ...session,
      ...(converted.notes.length === 0 ? {} : { notes: converted.notes }),
      ...(converted.localFiles === undefined ? {} : { localFiles: converted.localFiles }),
    };
  }

  /** Registers bytes with no file behind them yet (a merge result, for example). */
  async adopt(made: Uint8Array, fileName: string): Promise<DocumentSession> {
    const bytes = await this.settleSignatures(made, null);
    const document: StoredDocument = {
      id: randomUUID(),
      filePath: null,
      fileName,
      bytes,
      ...(await this.readFacts(bytes)),
      dirty: true,
      history: new DocumentHistory(),
      savedBytes: null,
    };
    this.documents.set(document.id, document);
    return toSession(document);
  }

  has(docId: string): boolean {
    return this.documents.has(docId);
  }

  session(docId: string): DocumentSession {
    return toSession(this.require(docId));
  }

  bytes(docId: string): Uint8Array {
    return this.require(docId).bytes;
  }

  /** Every version of the document still held: the current one, and those Undo and Redo keep. */
  versions(docId: string): Uint8Array[] {
    const document = this.require(docId);
    return [document.bytes, ...document.history.versions()];
  }

  /** Built off `toSession` so store-internal fields (history) can never leak out. */
  list(): DocumentSummary[] {
    return [...this.documents.values()].map((document) => {
      const { bytes: _bytes, ...summary } = toSession(document);
      return summary;
    });
  }

  /**
   * Swaps in post-op bytes and marks the document dirty. Rejects empty output.
   * The version being replaced goes on the undo stack first: this is the one
   * door every mutation passes through, so Undo covers all of them by
   * construction rather than by each op remembering to record itself.
   *
   * `tag` is optional and free-form (e.g. 'exhibit:A'). An op that passes one
   * gets it back from the undo/redo that steps over this change, which is how a
   * lane rolls its own UI state back alongside the bytes.
   *
   * `joinMark` names a step this change finishes (a bookmark fixed right after
   * the edit that left it): while that step is still the latest, no new step is
   * recorded, so one Undo takes back both. Otherwise it is a step of its own.
   */
  async setBytes(
    docId: string,
    result: Uint8Array,
    tag?: string,
    joinMark?: number,
    pageMap?: PageMap
  ): Promise<DocumentSession> {
    const document = this.require(docId);
    const pagesBefore = document.pageCount;
    if (result.byteLength === 0) {
      throw new Error(`Refusing to store an empty result for ${document.fileName}.`);
    }
    // An op that found nothing to do hands back the very same bytes: no change, no Undo step.
    if (result === document.bytes) return toSession(document);
    // A digital signature never survives a change: it signed the bytes before it.
    const bytes = await this.settleSignatures(result, document.bytes);
    const joins = joinMark !== undefined && document.history.state.undoMark === joinMark;
    if (!joins) document.history.record(document.bytes, tag, pageMap);
    document.bytes = bytes;
    Object.assign(document, await this.readFacts(bytes));
    document.dirty = true;
    this.announceMove(document, moveAcross(pageMap, pagesBefore, document.pageCount));
    return toSession(document);
  }

  /** Writes over the document's own path. Throws when it has never been saved. */
  async save(docId: string): Promise<SaveResult> {
    const document = this.require(docId);
    if (document.filePath === null) {
      throw new Error(`${document.fileName} has no file on disk yet – use Save As.`);
    }
    return this.saveTo(docId, document.filePath);
  }

  /** Atomic write: temp file in the target directory, then rename over the target. */
  async saveTo(docId: string, filePath: string): Promise<SaveResult> {
    const document = this.require(docId);
    await writeFileAtomic(filePath, document.bytes);
    document.filePath = filePath;
    document.fileName = basename(filePath);
    document.dirty = false;
    // Saving is not an edit: the history survives it, so the attorney can still
    // step back through what they did before the save.
    document.savedBytes = document.bytes;
    this.recentFiles.record(filePath);
    // From here Save writes this file again without asking, and receipts may open it.
    pathGrants.noteDocumentFile(filePath);
    pathGrants.noteWritten(filePath);
    return {
      filePath,
      byteLength: document.bytes.byteLength,
      savedAt: new Date().toISOString(),
    };
  }

  /** Steps the document back one edit. `applied: false` means there was none. */
  async undo(docId: string): Promise<UndoResult> {
    return this.step(this.require(docId), 'back');
  }

  /** Steps the document forward into the edit that was last undone. */
  async redo(docId: string): Promise<UndoResult> {
    return this.step(this.require(docId), 'forward');
  }

  undoState(docId: string): UndoState {
    return this.require(docId).history.state;
  }

  close(docId: string): void {
    this.documents.get(docId)?.history.clear();
    this.documents.delete(docId);
  }

  recent(): RecentFile[] {
    return this.recentFiles.list();
  }

  forgetRecent(filePath: string): RecentFile[] {
    return this.recentFiles.forget(filePath);
  }

  clearRecent(): RecentFile[] {
    return this.recentFiles.clear();
  }

  /**
   * Restores a snapshot with the same sanity the forward path applies: real
   * bytes and a real page count, both re-derived from what is being restored. A
   * restore that produced an empty or unreadable document would be exactly the
   * silent data loss undo exists to prevent, so it throws instead — and it
   * validates BEFORE the history moves, so a refused restore leaves both the
   * document and its history untouched. The entry's tag comes back with the
   * bytes so the renderer can undo its own state in the same beat.
   */
  private async step(document: StoredDocument, direction: 'back' | 'forward'): Promise<UndoResult> {
    const history = document.history;
    const entry = direction === 'back' ? history.peekBack() : history.peekForward();
    if (entry === null) return { applied: false, ...history.state };
    const restored = entry.bytes;
    if (restored.byteLength === 0) {
      throw new Error(`Refusing to restore an empty version of ${document.fileName}.`);
    }
    const facts = await this.readFacts(restored);
    if (facts.pageCount === 0) {
      throw new Error(`Refusing to restore a 0-page version of ${document.fileName}.`);
    }
    const pagesBefore = document.pageCount;
    if (direction === 'back') history.stepBack(document.bytes);
    else history.stepForward(document.bytes);
    document.bytes = restored;
    Object.assign(document, facts);
    // Undo runs the change's move backwards; redo runs it again.
    const stepMap =
      entry.pageMap === undefined || direction === 'forward'
        ? entry.pageMap
        : invertPageMap(entry.pageMap, pagesBefore);
    this.announceMove(document, moveAcross(stepMap, pagesBefore, document.pageCount));
    document.dirty = restored !== document.savedBytes;
    return { applied: true, tag: entry.tag, ...history.state };
  }

  private announceMove(document: StoredDocument, move: PageMove | null): void {
    if (move !== null) this.onPagesMoved?.(document.id, move);
  }

  private require(docId: string): StoredDocument {
    const document = this.documents.get(docId);
    if (document === undefined) throw new UnknownDocumentError(docId);
    return document;
  }
}

function toSession(document: StoredDocument): DocumentSession {
  return {
    id: document.id,
    filePath: document.filePath,
    fileName: document.fileName,
    bytes: document.bytes,
    pageCount: document.pageCount,
    dirty: document.dirty,
    pagesTooLargeToDraw: document.pagesTooLargeToDraw,
  };
}
