/**
 * An export asks for its pages one at a time, and a change to the document can
 * land between two of them: reorder three pages after the first was read, and
 * the Word file held page 1 twice and page 2 not at all, and said "3 pages
 * exported". So every page has to come from the version the export began with,
 * or the export stops.
 *
 * Only what is read from the open document is held to this. A copy made for
 * recognition was taken from the first version and cannot change.
 */

import { PageNotReadyError } from '@shared/page-revision';
import type { ExporterContext } from './exporter';

export const CHANGED_DURING_EXPORT =
  'The document changed while it was being exported, so the export was stopped. ' +
  'Files already written show it as it was before. Export it again.';

/** Its own kind of failure: a reader that skips a page which will not answer must not skip this. */
export class DocumentChangedError extends Error {
  constructor() {
    super(CHANGED_DURING_EXPORT);
    this.name = 'DocumentChangedError';
  }
}

/** For a reader that takes null for a page that failed. */
export function nullUnlessChanged(error: unknown): null {
  if (error instanceof DocumentChangedError || error instanceof PageNotReadyError) throw error;
  return null;
}

export function fromOneVersion(
  docId: string,
  isCurrent: () => boolean,
  context: ExporterContext,
  revision: number
): ExporterContext {
  const held = async <T>(asked: string, read: (revision?: number) => Promise<T>): Promise<T> => {
    if (asked !== docId) return read();
    if (!isCurrent()) throw new DocumentChangedError();
    const answer = await read(revision);
    if (!isCurrent()) throw new DocumentChangedError();
    return answer;
  };
  return {
    ...context,
    requestRaster: (request) =>
      held(request.docId, (revision) => context.requestRaster({ ...request, revision })),
    requestLayout: (request) =>
      held(request.docId, (revision) => context.requestLayout({ ...request, revision })),
    // Recognition photographs the open document too, page by page.
    recognizeText: (asked, bytes, pages, progress) =>
      held(asked, (revision) => context.recognizeText(asked, bytes, pages, progress, revision)),
  };
}
