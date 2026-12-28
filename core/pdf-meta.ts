/**
 * Pure PDF metadata reads. Node-safe: no Electron, no DOM, no React.
 * Kept out of core/ops/ so the ops lane owns that directory outright.
 */

import type { PDFDocument } from 'pdf-lib';
import { MAX_PAGES, tooManyPagesMessage } from '@shared/size-limits';
import { loadInPlace } from './streams/load-in-place';
import { pagesTooLargeToDraw } from './streams/page-unpack';
import { assertUnpackedWhole } from './streams/parser-streams';

/** Loud failure beats a silently-empty document. */
export class EmptyDocumentError extends Error {
  readonly code = 'EMPTY_DOCUMENT';
  constructor(message: string) {
    super(message);
    this.name = 'EmptyDocumentError';
  }
}

/** A document past MAX_PAGES: refused where it comes in, before any job can run over it. */
export class TooManyPagesError extends Error {
  readonly code = 'TOO_MANY_PAGES';
  constructor(
    readonly pageCount: number,
    message: string
  ) {
    super(message);
    this.name = 'TooManyPagesError';
  }
}

/** Throws TooManyPagesError past `limit` pages. */
export function assertPageLimit(pageCount: number, limit: number = MAX_PAGES): void {
  const refusal = tooManyPagesMessage(pageCount, limit);
  if (refusal !== null) throw new TooManyPagesError(pageCount, refusal);
}

/**
 * Loads a PDF byte array for counting. Throws EmptyDocumentError on empty bytes
 * or a zero-page document rather than reporting a successful open of nothing,
 * TooManyPagesError past the page limit, and StreamTooLargeError when a packed
 * part of the file unpacks past the size limit.
 */
async function loadCounted(bytes: Uint8Array): Promise<PDFDocument> {
  if (bytes.byteLength === 0) {
    throw new EmptyDocumentError('The file is empty (0 bytes) – nothing to open.');
  }
  const document = await loadInPlace(bytes);
  assertUnpackedWhole(document);
  const pageCount = document.getPageCount();
  if (pageCount < 1) {
    throw new EmptyDocumentError('The PDF reports zero pages – refusing to open it.');
  }
  assertPageLimit(pageCount);
  return document;
}

/** Page count of a PDF byte array, refusing what `loadCounted` refuses. */
export async function countPages(bytes: Uint8Array): Promise<number> {
  return (await loadCounted(bytes)).getPageCount();
}

/** What the doc store keeps about each version of a document. */
export interface PageFacts {
  pageCount: number;
  /** 1-based pages the viewer must not draw: a part of each unpacks past the size limit. */
  pagesTooLargeToDraw: number[];
}

/**
 * The page count and the pages too large to draw, from ONE load: every open
 * and every change in the doc store passes through here, so the viewer's
 * answer always belongs to the very bytes it is about to draw.
 */
export async function readPageFacts(bytes: Uint8Array): Promise<PageFacts> {
  const document = await loadCounted(bytes);
  return {
    pageCount: document.getPageCount(),
    pagesTooLargeToDraw: pagesTooLargeToDraw(document),
  };
}

/**
 * Guard for any 1-based page index before it is used to slice a document.
 * A collapsed window must error loudly, never produce an empty result.
 */
export function assertPageInRange(page: number, pageCount: number, label = 'page'): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    throw new RangeError(
      `There is no ${label} ${page}: this document has pages 1 through ${pageCount}.`
    );
  }
}
