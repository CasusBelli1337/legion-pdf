/**
 * The renderer half of the size limit on pages. pdf.js unpacks whatever a page
 * draws from with no ceiling, so a page built to unpack into gigabytes would
 * take the window down with it. The main process names those pages with every
 * version of a document's bytes (`DocumentSession.pagesTooLargeToDraw`, from
 * core/streams/page-unpack.ts); the answer is remembered here against the very
 * byte array it came with, and `loadDocument` (./pdfjs.ts) – the one door every
 * pdf.js document in the app comes through – guards each page it hands out.
 *
 * A guarded page still gives its size, so the page keeps its place in the
 * scroll; drawing it, reading its text or its annotations throws
 * PageTooLargeError, whose message is the sentence said in its place. The
 * viewer, the thumbnails, print, find and the raster path (OCR, redaction)
 * are all covered by that one door, so none of them can forget.
 */

import type { DocumentSession } from '@shared/types';
import { pageTooLargeMessage } from '@shared/size-limits';

const NONE: ReadonlySet<number> = new Set();
const verdicts = new WeakMap<Uint8Array, ReadonlySet<number>>();

/** A page was asked to draw (or give up its text) that unpacks past the size limit. */
export class PageTooLargeError extends Error {
  readonly code = 'PAGE_TOO_LARGE';
  constructor(readonly page: number) {
    super(pageTooLargeMessage(page));
    this.name = 'PageTooLargeError';
  }
}

/** Remembers which pages of a session's bytes must not be drawn. Call as each session arrives. */
export function rememberPagesTooLarge(
  session: Pick<DocumentSession, 'bytes' | 'pagesTooLargeToDraw'>
): void {
  const pages = session.pagesTooLargeToDraw ?? [];
  if (pages.length > 0) verdicts.set(session.bytes, new Set(pages));
}

/** The pages of these exact bytes that must not be drawn; empty for bytes nobody named. */
export function pagesTooLargeIn(bytes: Uint8Array): ReadonlySet<number> {
  return verdicts.get(bytes) ?? NONE;
}

/** Everything of a pdf.js page that unpacks what the page draws from. */
interface UnpackingCalls {
  render: unknown;
  getTextContent: unknown;
  streamTextContent: unknown;
  getOperatorList: unknown;
  getAnnotations: unknown;
}

/** The page itself is kept (its size, its number); every call that would unpack it refuses. */
function refusing<P extends object>(page: P, pageNumber: number): P {
  const refusal = (): Promise<never> => Promise.reject(new PageTooLargeError(pageNumber));
  const calls: UnpackingCalls = {
    // render hands back a task, not a promise; refusing at once is what every caller awaits.
    render: () => {
      throw new PageTooLargeError(pageNumber);
    },
    getTextContent: refusal,
    streamTextContent: () => {
      throw new PageTooLargeError(pageNumber);
    },
    getOperatorList: refusal,
    getAnnotations: refusal,
  };
  return Object.assign(page, calls);
}

interface PagedDocument {
  getPage(pageNumber: number): Promise<unknown>;
}

/** Guards `document` so the pages in `refused` are never unpacked. Returns the same document. */
export function guardPages<D extends PagedDocument>(document: D, refused: ReadonlySet<number>): D {
  if (refused.size === 0) return document;
  const pages: PagedDocument = document;
  const getPage = pages.getPage.bind(pages);
  pages.getPage = async (pageNumber: number) => {
    const page = await getPage(pageNumber);
    const named = refused.has(pageNumber) && typeof page === 'object' && page !== null;
    return named ? refusing(page, pageNumber) : page;
  };
  return document;
}
