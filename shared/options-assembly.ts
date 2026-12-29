/**
 * Option and detail shapes for the assembly lane (core/ops/**): merge, split,
 * reorder, rotate, delete, extract, insert, bookmarks, scrub, flatten.
 * Types only — re-exported type-only from @shared/types.
 */

import type { PageRangeSpec, PdfRect } from './types';
import type { HiddenCategory, UncheckedPassage } from './options-sanitize';

/* ── ops: assembly and page organization (lane B) ─────────────────────── */

/** One input to a merge, in the order the user arranged it. */
export interface MergeSource {
  /** Doc already in the store, or an absolute path to read from disk. */
  docId?: string;
  filePath?: string;
}

export interface MergeOptions {
  sources: MergeSource[];
  /** Keep each source's outline as a top-level bookmark named after the file. */
  preserveBookmarks: boolean;
  /**
   * The top-level bookmark per file (default on). Off keeps each file's own
   * bookmarks at the top level without one entry per file.
   */
  bookmarkEachFile?: boolean;
}

/**
 * What core/ops/merge reports: how many pages each source contributed, and how
 * many form fields of a later file were renamed because an earlier file's form
 * already used the name (core/ops/form-carry.ts).
 */
export interface MergePagesDetail {
  perSourcePages: number[];
  notes: string[];
  fieldsRenamed: number;
}

/**
 * What `ops:merge` returns. Merge builds a WHOLE NEW document, so the main
 * process adopts the bytes into the store and reports the id the renderer opens
 * in a fresh tab.
 */
export interface MergeDetail extends MergePagesDetail {
  /** Store id of the new combined document. */
  docId: string;
  /**
   * What converting a non-PDF input had to say, each sentence led by that
   * file's name ("notice.html: 3 linked items … were not loaded."); usually empty.
   */
  notes: string[];
}

export interface SplitOptions {
  /** Ranges such as "1-30, 31-60"; each range becomes one output document. */
  ranges: PageRangeSpec[];
}

/** What core/ops/split reports: one byte array per requested range, in order. */
export interface SplitPartsDetail {
  parts: Uint8Array[];
  partPageCounts: number[];
  /** Receipt sentences (pages that could not be read exactly); usually empty. */
  notes: string[];
}

/** What a page op that may need to say something adds to its result. */
export interface PageOpNotes {
  /** Receipt sentences (pages that could not be read exactly); usually empty. */
  notes: string[];
}

/**
 * What `ops:split` returns. The parts are adopted into the store in the main
 * process, so only their ids cross IPC — the bytes never travel twice.
 */
export interface SplitDetail {
  /** Store id per requested range, in request order. */
  partDocIds: string[];
  partPageCounts: number[];
  notes: string[];
}

/** For each OLD page, in order: its new 1-based number, or null when it is gone. */
export type PageMap = (number | null)[];

/**
 * What a change did to the page numbers. `unknown` is a change that altered
 * the page count without saying how: nothing pinned to a page number can be
 * trusted across it.
 */
export type PageMove = { map: PageMap } | { unknown: true };

/** One place on a page, in the page's own coordinates. */
export interface PageArea {
  page: number;
  rect: PdfRect;
}

/** What a change rewrote: every page, whole pages by number, or only areas of them. */
export type Rewritten = 'all' | readonly (number | PageArea)[];

/**
 * What the window is told about a change: a move, or what was rewritten
 * where it is. A placed signature does not mind the second; a redaction mark
 * was made on what the page said before, so it goes.
 */
export type PageNews = PageMove | { changed: Rewritten };

/** Pushed on `file:pagesMoved` whenever a document's pages are renumbered. */
export interface PagesMovedEvent {
  docId: string;
  move: PageNews;
}

export interface ReorderOptions {
  /** Complete 1-based permutation of the document's pages. */
  order: number[];
}

export type RotationDegrees = 90 | 180 | 270;

export interface RotateOptions {
  pages: number[];
  /** Clockwise degrees added to each page's existing rotation. */
  degrees: RotationDegrees;
}

export interface DeletePagesOptions {
  pages: number[];
}

export interface ExtractOptions {
  pages: number[];
  /** Also delete the extracted pages from the source document. */
  removeFromSource: boolean;
}

/**
 * What core/ops/extract reports. `bytes` on the OpResult is the EXTRACTED
 * document; the source rides along here so the caller can swap the store's copy
 * in one step. It is the unchanged input unless `removeFromSource` was set, in
 * which case it is the source REBUILT without the extracted pages.
 */
export interface ExtractPagesDetail {
  sourceBytes: Uint8Array;
  sourcePageCount: number;
  /** 1-based pages that were pulled out, in document order. */
  extractedPages: number[];
  notes: string[];
}

/** What `ops:extract` returns. The extracted document is adopted into the store. */
export interface ExtractDetail {
  /** Store id of the new document holding the extracted pages. */
  docId: string;
  extractedPages: number[];
  /** True when the source was rebuilt without those pages (`removeFromSource`). */
  sourceRebuilt: boolean;
  /** The source's page count after the op; unchanged unless `sourceRebuilt`. */
  sourcePageCount: number;
  notes: string[];
}

export interface InsertBlankOptions {
  /** 1-based index the blank page takes after insertion. */
  atPage: number;
  count: number;
  /** Defaults to the size of the page it is inserted before. */
  size?: { width: number; height: number };
}

export interface InsertFromOptions {
  atPage: number;
  sourceFilePath: string;
  /** Omit to insert every page of the source. */
  sourcePages?: number[];
}

/** Form fields of the inserted file renamed so the two forms do not share answers. */
export interface InsertFromDetail {
  fieldsRenamed: number;
  /** Receipt sentences (pages that could not be read exactly); usually empty. */
  notes: string[];
}

/** A node in the document outline; children nest arbitrarily deep. */
export interface BookmarkNode {
  title: string;
  /** With no known target, page is only a navigation hint for the panel. */
  noTarget?: boolean;
  /** 1-based destination page. */
  page: number;
  children: BookmarkNode[];
}

export interface ScrubMetadataOptions {
  clearInfoDict: boolean;
  clearXmp: boolean;
  /** Also drop embedded file attachments rather than only warning. */
  removeAttachments: boolean;
  /** Also remove comments and markup, with their pop-ups, replies and appearances. */
  removeComments?: boolean;
  /**
   * The checklist's ticked lines. When given, it decides every listed category
   * (comments and attachments included); when omitted, only the flags above
   * apply and the file-level hidden carriers are cleared as before.
   */
  remove?: HiddenCategory[];
  /**
   * Passages the checks could not clear that the attorney chose to remove all
   * the same ("Remove this text too"): each a box on a page, as the look
   * reported it.
   */
  removePassages?: PassagePlace[];
}

/** A passage by its place: a box (PDF user space) on a 1-based page. */
export interface PassagePlace {
  page: number;
  box: PdfRect;
}

/** What became of the passages removed at the attorney's request. */
export interface ForcedRemoval {
  removed: PassagePlace[];
  /** Nothing could be taken out here from the page itself (text inside a reusable graphic). */
  left: PassagePlace[];
  /** Pages drawn before and after and found identical. */
  identicalPages: number[];
  /** Pages whose picture changed where the text was taken out. */
  changedPages: number[];
  /** Pages that could not be drawn to compare. */
  undrawnPages: number[];
}

export interface ScrubDetail {
  clearedFields: string[];
  attachmentsFound: number;
  attachmentsRemoved: number;
  commentsFound: number;
  commentsRemoved: number;
  /** Saved versions the file arrived with; 1 means it had no edit history. */
  revisionsBefore: number;
  /** Objects nothing in the document used any more, dropped from the file. */
  unreferencedRemoved: number;
  /** Found and deliberately left in place, said in plain English. */
  reported: string[];
  /** What the checks could not be sure about, with page numbers, said rather than skipped. */
  couldNotCheck: string[];
  /**
   * How the removal of hidden text and pictures was proved by drawing the
   * changed pages before and after; absent when nothing of the kind was removed.
   */
  proof?: string;
  /** The doubts in `couldNotCheck` that have a place on a page, passage by passage. */
  passages?: UncheckedPassage[];
  /** Present when `removePassages` was asked for. */
  forced?: ForcedRemoval;
}

export interface FlattenOptions {
  /** Restrict to a subset; omit for the whole document. */
  pages?: number[];
}

export interface FlattenDetail {
  annotationsFlattened: number;
  /** Sticky notes removed rather than flattened: a note is not page content. */
  notesRemoved: number;
  /** Links left working: they carry no ink to flatten. */
  linksKept: number;
}

/**
 * One form field's new value, addressed by its fully-qualified AcroForm name.
 * Text and dropdown fields take a string; a checkbox takes a boolean; a radio
 * group takes the selected option's export value as a string.
 */
export interface FormFieldValue {
  name: string;
  value: string | boolean;
}

export interface FillFormOptions {
  values: FormFieldValue[];
}

export interface FillFormDetail {
  /** Both counts, and they must match — a skipped field is a thrown error. */
  requested: number;
  applied: number;
  /** Every box of the fields written, on every page that shows one. */
  areas: PageArea[];
}
