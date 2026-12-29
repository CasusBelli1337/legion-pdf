/**
 * Core contracts shared by all four zones (shared / core / electron / src).
 * Per-feature tool option shapes live in ./tool-options and are re-exported
 * here so every zone has a single import point: `@shared/types`.
 */

export type * from './tool-options';
export type * from './centurion-tools';
export type * from './options-esign';
export type * from './options-export';
export type * from './options-convert';
export type * from './options-edit';
export type * from './options-comments';
export type * from './layout-model';
export type * from './update-types';
export type * from './centurion-models';

/** A point in PDF user space: origin bottom-left, units are points (1/72"). */
export interface PdfPoint {
  x: number;
  y: number;
}

/** A rectangle in PDF user space, anchored at its bottom-left corner. */
export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Page dimensions in PDF points. */
export interface PageSize {
  width: number;
  height: number;
}

/** Where a stamp sits on the page. */
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Horizontal placement for headers/footers that span the page. */
export type Alignment = 'left' | 'center' | 'right';

/** A human-entered page range such as "1-30, 45, 60-62". Parsed in core/. */
export type PageRangeSpec = string;

/**
 * One open document tab. The main process byte store is the source of truth;
 * the renderer holds a structured-clone copy of `bytes` for pdfjs.
 */
export interface DocumentSession {
  /** uuid, assigned by the main-process doc store. */
  id: string;
  /** null = never saved (e.g. a fresh combine result). */
  filePath: string | null;
  /** Basename for tab labels and the status footer. */
  fileName: string;
  /**
   * CURRENT working copy, post-ops, possibly unsaved. Empty only when `inParts`
   * is set: in the window, a large document's bytes stay in the main process.
   */
  bytes: Uint8Array;
  /** Which version the empty `bytes` stand for, and its real size (`#seam:document-parts`). */
  inParts?: { version: number; byteLength: number };
  /**
   * Counts every change to this document, Undo and Redo included. A redaction
   * names the one its marks were drawn on (`RedactRequest.revision`).
   */
  revision?: number;
  pageCount: number;
  dirty: boolean;
  /**
   * 1-based pages of THESE bytes the viewer must not hand to pdf.js: a part of
   * each unpacks past the size limit (core/streams/page-unpack.ts). Absent or
   * empty = draw every page. Rides with the bytes so the answer is never stale.
   */
  pagesTooLargeToDraw?: number[];
}

/** Session metadata without the bytes — for lists, recents, and logging. */
export type DocumentSummary = Omit<DocumentSession, 'bytes' | 'inParts'>;

/**
 * Every core/ function returns this. Callers MUST assert the pagesIn/pagesOut
 * relation they expect; a silently-empty result is a bug, never a result.
 */
export interface OpResult<T = undefined> {
  /** Output PDF bytes. MUST be non-empty. */
  bytes: Uint8Array;
  pagesIn: number;
  /** Caller asserts the expected relation to pagesIn. */
  pagesOut: number;
  /** Op-specific evidence, e.g. `{ batesApplied: string[] }`. */
  detail: T;
}

/** Thrown when a page range validates to zero pages against the real document. */
export class RangeCollapseError extends Error {
  readonly code = 'RANGE_COLLAPSE';
  constructor(
    readonly requested: string,
    readonly pageCount: number
  ) {
    super(`Page range "${requested}" selects no pages in a ${pageCount}-page document.`);
    this.name = 'RangeCollapseError';
  }
}

/** Errors do not survive IPC as classes; main serializes them into this. */
export interface SerializedError {
  name: string;
  message: string;
  code?: string;
}

/** True when an unknown value is a RangeCollapseError or its serialized twin. */
export function isRangeCollapseError(value: unknown): boolean {
  return (
    value instanceof RangeCollapseError ||
    (typeof value === 'object' &&
      value !== null &&
      (value as { code?: unknown }).code === 'RANGE_COLLAPSE')
  );
}

/**
 * The sentinel a cancelled OCR run carries in its error message. Main throws it
 * and the renderer matches on it, so it lives here rather than as two string
 * constants that can drift apart.
 */
export const OCR_CANCELLED = 'OCR_CANCELLED';

/** Streamed by every long-running op on `<group>:progress`. UI shows "Page 37/214". */
export interface ProgressEvent {
  /**
   * The document being worked on, or null when the op is BUILDING one that does
   * not exist yet (combine). The UI shows a null-id event against whatever it is
   * currently running.
   */
  docId: string | null;
  /** Plain-English phase label, e.g. "Reading pages" or "Burning redactions". */
  phase: string;
  current: number;
  total: number;
  message?: string;
}

/** One hit from ViewerApi.findText / search-based redaction. */
export interface TextMatch {
  /** 1-based page number. */
  page: number;
  text: string;
  /** Ordinal of this match within the whole document. */
  index: number;
  /** Highlight boxes in PDF user space. */
  quads: PdfRect[];
  /** True when the hit is text a reader cannot see: invisible, white, off the page or under a picture. */
  hidden?: boolean;
}

/** An entry in the recent-files list persisted to userData. */
export interface RecentFile {
  filePath: string;
  fileName: string;
  /** ISO 8601 timestamp of the most recent open. */
  openedAt: string;
}

/** Result of writing a document to disk. */
export interface SaveResult {
  filePath: string;
  byteLength: number;
  savedAt: string;
}

/**
 * Whether a document has anything to step back to, and anything to step forward
 * to. The undo history is main-process state (it wraps the doc store's bytes),
 * so the renderer asks rather than tracks.
 */
export interface UndoState {
  canUndo: boolean;
  canRedo: boolean;
  /**
   * Which change an undo would take back right now: a number unique within
   * this document's history, carried across undo and redo with the change it
   * names. The footer's "Undo" link holds on to it, so the link can only ever
   * take back the change its line describes. Absent when there is nothing to
   * undo.
   */
  undoMark?: number;
  /**
   * The latest step let go to save memory because the document is very large;
   * it and everything before it can no longer be undone. Absent when none was.
   */
  lostMark?: number;
}

/**
 * What one undo/redo returns. `applied` is false when there was nothing to step
 * to — a no-op, never an error — and the state fields describe the doc AFTER.
 */
export interface UndoResult extends UndoState {
  applied: boolean;
  /**
   * Op tag of the change that was undone/redone, e.g. 'exhibit:A' — lanes use
   * it to roll UI state back with the bytes. Undefined when the change carried
   * no tag, or when nothing applied.
   */
  tag?: string;
}

/**
 * Files the OS handed the app: double-clicked in Explorer, dropped on the icon,
 * or passed on the command line. Pushed on `app:openFiles`, which can fire
 * before the renderer has mounted — a subscriber may receive a backlog.
 */
export interface OpenFilesEvent {
  /** Absolute paths, in the order the OS listed them. */
  paths: string[];
  /**
   * What the OS asked for. 'open' (the default) opens a tab per path;
   * 'combine' is Explorer's "Combine in Legion PDF" verb — every path arrives
   * in one event and the Combine Files panel opens with them listed.
   */
  intent?: 'open' | 'combine';
}

/** Answer to `app:version` — shown in Help > About and the status footer. */
export interface AppVersionInfo {
  app: string;
  electron: string;
  chrome: string;
  node: string;
  /**
   * THIRD-PARTY-NOTICES.txt as installed, or the repo's copy in a development
   * run; null when it is missing (About then says so instead of linking).
   */
  noticesPath: string | null;
}

/** Menu actions the main process forwards to the renderer over `app:menu`. */
export type MenuAction =
  | 'open'
  | 'createPdf'
  | 'combineFiles'
  | 'save'
  | 'saveAs'
  | 'exportAs'
  | 'print'
  | 'closeTab'
  | 'undo'
  | 'redo'
  | 'editText'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitPage'
  | 'actualSize'
  | 'fitWidth'
  | 'goToPage'
  | 'deletePages'
  | 'insertPages'
  | 'rotatePages'
  | 'documentProperties'
  | 'splitView'
  | 'about'
  | 'checkForUpdates'
  | 'sendFeedback';

/**
 * What the attorney chose when asked about unsaved work. Raised as a NATIVE
 * dialog from the main process — a renderer-side confirm blocks the renderer
 * thread, which freezes the viewer behind the prompt and wedges the app under
 * automation.
 */
export type CloseChoice = 'save' | 'discard' | 'cancel';
