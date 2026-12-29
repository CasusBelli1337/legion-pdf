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
  PageNews,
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
import type { PageStep, Touched } from './page-ledger';
import { toSession, type StoredDocument } from './stored-document';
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
  onPagesMoved?: (docId: string, news: PageNews) => void;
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

/** Thrown when a docId is not in the store — always a caller bug, never silent. */
export class UnknownDocumentError extends Error {
  readonly code = 'UNKNOWN_DOCUMENT';
  constructor(docId: string) {
    super(`No open document with id ${docId}.`);
    this.name = 'UnknownDocumentError';
  }
}

export class DocStore {
  private readonly drawings = new Map<string, DocumentSession>();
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
      steps: [],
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
  async adopt(
    made: Uint8Array,
    fileName: string,
    beforePublish?: (bytes: Uint8Array) => void
  ): Promise<DocumentSession> {
    const bytes = await this.settleSignatures(made, null);
    const document: StoredDocument = {
      id: randomUUID(),
      filePath: null,
      fileName,
      bytes,
      ...(await this.readFacts(bytes)),
      dirty: true,
      steps: [],
      history: new DocumentHistory(),
      savedBytes: null,
    };
    beforePublish?.(bytes);
    this.documents.set(document.id, document);
    return toSession(document);
  }

  /**
   * A renderer can read this copy. Only ordinary documents have a save path or history.
   * `ownPages`: only pages Legion PDF has just built will be drawn, so the ceiling
   * that keeps a file from outside from unpacking without end does not apply
   * (the picture of a 30 by 42 inch sheet is over it).
   */
  async openDrawing(
    bytes: Uint8Array,
    fileName: string,
    ownPages = false
  ): Promise<{ id: string }> {
    const facts = await this.readFacts(bytes);
    const id = randomUUID();
    this.drawings.set(id, {
      id,
      fileName,
      bytes,
      filePath: null,
      dirty: false,
      ...facts,
      ...(ownPages ? { pagesTooLargeToDraw: [] } : {}),
    });
    return { id };
  }

  /** Every change since the document was opened, for whoever holds a page number from earlier. */
  steps(id: string): readonly PageStep[] {
    return this.require(id).steps;
  }

  /** Even an edit followed by Undo invalidates a photograph in flight. */
  currentVersion(id: string): () => boolean {
    const document = this.require(id);
    const revision = document.steps.length;
    return () => this.documents.get(id) === document && document.steps.length === revision;
  }

  has(docId: string): boolean {
    return this.documents.has(docId);
  }

  session(docId: string): DocumentSession {
    return this.drawings.get(docId) ?? toSession(this.require(docId));
  }

  bytes(docId: string): Uint8Array {
    return this.drawings.get(docId)?.bytes ?? this.require(docId).bytes;
  }

  /** Every version of the document still held: the current one, and those Undo and Redo keep. */
  versions(docId: string): Uint8Array[] {
    const drawing = this.drawings.get(docId);
    if (drawing) return [drawing.bytes];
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
   *
   * `touched` names the pages whose content it rewrote. An op that does not say is
   * taken to have rewritten them all, unless it only moved pages.
   */
  async setBytes(
    docId: string,
    result: Uint8Array,
    tag?: string,
    joinMark?: number,
    pageMap?: PageMap,
    touched: Touched = pageMap === undefined ? 'all' : []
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
    // Before anything moves: whoever reads the document meanwhile gets the old
    // version whole, never new bytes whose moved pages are not announced yet.
    const facts = await this.readFacts(bytes);
    const joins = joinMark !== undefined && document.history.state.undoMark === joinMark;
    if (joins) document.history.join(touched);
    else document.history.record(document.bytes, tag, pageMap, touched);
    document.bytes = bytes;
    Object.assign(document, facts);
    document.dirty = true;
    this.noteStep(document, moveAcross(pageMap, pagesBefore, document.pageCount), touched);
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
    this.drawings.delete(docId);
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
    this.noteStep(document, moveAcross(stepMap, pagesBefore, document.pageCount), entry.touched);
    document.dirty = restored !== document.savedBytes;
    return { applied: true, tag: entry.tag, ...history.state };
  }

  /** The ledger first, then the window: `revision` and the news are never apart. */
  private noteStep(document: StoredDocument, move: PageMove | null, touched: Touched): void {
    document.steps.push({ move, touched });
    if (move !== null) this.onPagesMoved?.(document.id, move);
    const isLost = move !== null && 'unknown' in move;
    if (!isLost && touched.length > 0) this.onPagesMoved?.(document.id, { changed: touched });
  }

  private require(docId: string): StoredDocument {
    const document = this.documents.get(docId);
    if (document === undefined) throw new UnknownDocumentError(docId);
    return document;
  }
}
