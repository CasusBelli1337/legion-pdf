// #seam:page-moves
/**
 * Which version of a document a page number was read from.
 *
 * A page number found by a search, a selection or a drag names a page only until
 * the document changes. So whoever will turn page numbers into a redaction mark
 * takes a `PagesRead` from where it reads them – the open PDF, or the page on
 * screen – and hands it in with them. The marks store takes nothing read from
 * another version than today's, and writes the version into the mark
 * (`MarkOrigin`), which the main process checks against its own record
 * (`electron/services/page-ledger.ts`).
 * (Search, move two pages, Mark all: the bars went onto the wrong page and the
 * report said verified. Found in review, 2026-12-28; also in 0.10.1.)
 *
 * WHAT IS ON SCREEN CAN BE OLDER THAN THE DOCUMENT. An edit never blanks the
 * page: new bytes load, then each page is drawn again, and until then the old
 * picture and the old text stand there. So the version is tied to the pdf.js
 * document when it loads (`noteLoaded`) and to a page only when its picture AND
 * its text layer are there (`notePageShown`), or its text has failed and never will be.
 */

import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { getSessionBytes, useAppStore } from '@renderer/app/store';

export interface PagesRead {
  docId: string;
  /** `DocumentSession.revision`; undefined when the document is not open. */
  revision: number | undefined;
  /** Moves heard of: tells the moment between the news of a change and the new session. */
  news: number;
}

interface News {
  count: number;
  heardAt: number | undefined;
}

const news = new Map<string, News>();
const readFrom = new WeakMap<PDFDocumentProxy, PagesRead>();
const loaded = new Map<string, { bytes: Uint8Array; document: PDFDocumentProxy }>();

/** What stands on a page that is in the window, whichever version it is of. */
interface Drawn {
  document: PDFDocumentProxy;
  /** False when the picture is there and its text could not be read. */
  hasText: boolean;
  /** Being drawn again: what was there stands until the new drawing is whole. */
  redrawing: boolean;
}
const drawn = new Map<string, Drawn>();

function revisionOf(docId: string): number | undefined {
  return useAppStore.getState().sessions.find((item) => item.id === docId)?.revision;
}

/** Called first when main tells of a change, before anything follows it. */
export function notePagesNews(docId: string): void {
  news.set(docId, { count: (news.get(docId)?.count ?? 0) + 1, heardAt: revisionOf(docId) });
}

export function pagesNow(docId: string): PagesRead {
  return { docId, revision: revisionOf(docId), news: news.get(docId)?.count ?? 0 };
}

/** False once the document has changed in any way since, or main has said that it has. */
export function isStillNow(read: PagesRead): boolean {
  const now = pagesNow(read.docId);
  const last = news.get(read.docId);
  const awaitsSession = last?.heardAt !== undefined && last.heardAt === now.revision;
  return !awaitsSession && read.revision === now.revision && read.news === now.news;
}

/**
 * The viewer has loaded these bytes and searches them; returns the way to take it back.
 * Undo and Redo answered by one refresh leave a large document's bytes as they were
 * (`keepingSameBytes`) two changes later: nothing loads again, so the stamp follows
 * the revision for as long as these are still the document's bytes.
 */
export function noteLoaded(docId: string, bytes: Uint8Array, document: PDFDocumentProxy) {
  let stampedAt: number | undefined;
  const stamp = (): void => {
    stampedAt = revisionOf(docId);
    if (getSessionBytes(docId) === bytes) readFrom.set(document, pagesNow(docId));
  };
  stamp();
  loaded.set(docId, { bytes, document });
  const stopFollowing = useAppStore.subscribe(() => {
    if (revisionOf(docId) !== stampedAt) stamp();
  });
  return (): void => {
    stopFollowing();
    if (loaded.get(docId)?.document === document) loaded.delete(docId);
  };
}

const pageKey = (docId: string, page: number): string => `${docId}:${page}`;

/**
 * A page's picture is on screen, and its text (or, with `hasText` false, the text
 * failed and is not coming). Returns what to call when it is about to be drawn again.
 */
export function notePageShown(
  docId: string,
  page: number,
  document: PDFDocumentProxy,
  hasText = true
) {
  const shown: Drawn = { document, hasText, redrawing: false };
  drawn.set(pageKey(docId, page), shown);
  return (): void => {
    shown.redrawing = true;
  };
}

/** The page has left the window, and what stood on it with it. */
export function forgetPage(docId: string, page: number): void {
  drawn.delete(pageKey(docId, page));
}

function current(document: PDFDocumentProxy | undefined): PagesRead | null {
  const read = document === undefined ? undefined : readFrom.get(document);
  return read !== undefined && isStillNow(read) ? read : null;
}

/** For whoever reads the open PDF (a search): null while it is not today's version. */
export function pagesLoaded(docId: string): PagesRead | null {
  return current(loaded.get(docId)?.document);
}

/** For a box drawn on the page: null until the page has been drawn again. */
export function pageShown(docId: string, page: number): PagesRead | null {
  const shown = drawn.get(pageKey(docId, page));
  return shown === undefined || shown.redrawing ? null : current(shown.document);
}

/** For words read off the page: null, too, when its text could not be read. */
export function textShown(docId: string, page: number): PagesRead | null {
  return drawn.get(pageKey(docId, page))?.hasText === true ? pageShown(docId, page) : null;
}

/**
 * Why a selection over these pages cannot become a mark now, or null when it can.
 * A page that is out of the window holds nobody back: nothing old is on screen
 * there, and its words are read from the document (Select All).
 */
export function whyNotMarked(docId: string, first: number, last: number): string | null {
  for (let page = first; page <= last; page += 1) {
    const shown = drawn.get(pageKey(docId, page));
    if (shown === undefined) continue;
    if (current(shown.document) === null) return FOUND_BEFORE_CHANGE;
    if (!shown.hasText) return PAGE_WITHOUT_WORDS;
  }
  return null;
}

/** Said when page numbers were found before the document changed. */
export const FOUND_BEFORE_CHANGE =
  'The document changed after that text was found, so nothing was marked. Search or select it again.';
/** Said when a selection takes in a page that was drawn and whose text failed. */
export const PAGE_WITHOUT_WORDS =
  'The words on one of those pages could not be read, so nothing was marked. Draw a box over them instead.';
/** Said when a page still shows what it said before a change. */
export const PAGE_NOT_REDRAWN = 'That page is still being redrawn. Try again in a moment.';
