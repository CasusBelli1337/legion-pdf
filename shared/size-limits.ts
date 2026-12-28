/**
 * How big a document Legion PDF will work on, and the sentences that say so.
 *
 * A hostile file can be small on disk and enormous in memory: a few hundred
 * kilobytes of compressed data that unpack to gigabytes, or a page tree of a
 * hundred thousand pages. These limits turn that into one plain sentence
 * instead of an exhausted computer. The numbers and the words that quote them
 * live together so they cannot drift apart.
 */

import { countOf } from './plural';
import { PRODUCT_NAME } from './product';

const MB = 1024 * 1024;

/**
 * The most one PDF stream may unpack to. Across the 100 real court filings and
 * red-team files we test against, the largest stream of any kind unpacks to
 * 10.7 MB (a losslessly stored scan) and the largest page content stream to
 * under 0.1 MB. A 24 x 36 inch color exhibit stored losslessly at 300 dpi
 * unpacks to about 233 MB, so 256 MB clears the largest legitimate stream we
 * can find a reason for, and one decode stays well inside a desktop's memory.
 */
export const MAX_UNPACKED_STREAM_BYTES = 256 * MB;

/**
 * The most pages a document may have and still open. Real productions and
 * administrative records run to tens of thousands of pages at the very most;
 * a file past this is either built to hurt or better handled in parts.
 */
export const MAX_PAGES = 50_000;

/**
 * From this size on, a document goes to the window in parts of
 * DOCUMENT_PART_BYTES instead of in one message (`#seam:document-parts`).
 */
export const LARGE_DOCUMENT_BYTES = 32 * MB;
export const DOCUMENT_PART_BYTES = 8 * MB;

/** From this many pages on, a whole-document job says how big it is before it starts. */
export const LONG_JOB_PAGES = 2_000;

function sizeWords(bytes: number): string {
  return bytes >= MB ? `${Math.round(bytes / MB)} MB` : countOf(bytes, 'byte');
}

/** The refusal when one part of a file unpacks past the limit. */
export function streamTooLargeMessage(limitBytes: number = MAX_UNPACKED_STREAM_BYTES): string {
  return (
    `A part of this file unpacks to more than ${sizeWords(limitBytes)} – ${PRODUCT_NAME} stopped ` +
    'rather than run out of memory.'
  );
}

/**
 * Said in place of a page the viewer will not draw (core/streams/page-unpack.ts):
 * "This page" on the page itself, "Page 7" anywhere else that reaches for it.
 */
export function pageTooLargeMessage(
  page: number | null = null,
  limitBytes: number = MAX_UNPACKED_STREAM_BYTES
): string {
  const which = page === null ? 'This page' : `Page ${page.toLocaleString('en-US')}`;
  return `${which} was not drawn: a part of it unpacks to more than ${sizeWords(limitBytes)}.`;
}

/** The most page numbers a sentence lists before it counts the rest. */
const PAGES_LISTED = 10;

function pageNumber(page: number): string {
  return page.toLocaleString('en-US');
}

/** "7", "7 and 9", "7, 9 and 12", "1, 2, … 10 and 990 others". */
function pageList(pages: readonly number[]): string {
  const shown = pages.slice(0, PAGES_LISTED).map(pageNumber);
  const rest = pages.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${countOf(rest, 'other')}`;
  const last = shown.pop() ?? '';
  return shown.length === 0 ? last : `${shown.join(', ')} and ${last}`;
}

/**
 * Said once when a job over the whole document (print, find, text recognition)
 * goes on without the pages too large to draw; null when none were.
 */
export function pagesLeftOutMessage(
  pages: readonly number[],
  limitBytes: number = MAX_UNPACKED_STREAM_BYTES
): string | null {
  if (pages.length === 0) return null;
  const size = sizeWords(limitBytes);
  if (pages.length === 1) {
    return `Page ${pageList(pages)} was left out: a part of it unpacks to more than ${size}.`;
  }
  return `Pages ${pageList(pages)} were left out: a part of each unpacks to more than ${size}.`;
}

/**
 * The refusal when marks sit on pages too large to draw: a page that cannot be
 * drawn cannot be rebuilt, so its marks cannot be destroyed, and nothing is.
 */
export function cannotRedactMessage(
  pages: readonly number[],
  limitBytes: number = MAX_UNPACKED_STREAM_BYTES
): string {
  const which = pages.length === 1 ? 'page' : 'pages';
  const each = pages.length === 1 ? 'it' : 'each';
  return (
    `Nothing was redacted: marked ${which} ${pageList(pages)} cannot be drawn, so the marks ` +
    `there cannot be destroyed. A part of ${each} unpacks to more than ${sizeWords(limitBytes)}.`
  );
}

/** The refusal for a document past `limit` pages, or null when it is within it. */
export function tooManyPagesMessage(pageCount: number, limit: number = MAX_PAGES): string | null {
  if (pageCount <= limit) return null;
  return (
    `This file has ${countOf(pageCount, 'page')}; ${PRODUCT_NAME} opens at most ` +
    `${countOf(limit, 'page')}. Split it into smaller files in the program that made it.`
  );
}

/**
 * The one-sentence heads-up before `job` (the sentence's subject: "The export")
 * runs over `pageCount` pages, or null when it is small enough to just start.
 */
export function longJobWarning(
  pageCount: number,
  job: string,
  threshold: number = LONG_JOB_PAGES
): string | null {
  if (pageCount < threshold) return null;
  return `${job} will go through ${countOf(pageCount, 'page')}, so it may take a while.`;
}
