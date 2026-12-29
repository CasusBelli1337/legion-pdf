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
  if (error instanceof DocumentChangedError) throw error;
  return null;
}

export function fromOneVersion(
  docId: string,
  isCurrent: () => boolean,
  context: ExporterContext
): ExporterContext {
  let hasMixed = false;
  const held = async <T>(asked: string, answer: Promise<T>): Promise<T> => {
    const page = await answer;
    if (asked !== docId) return page;
    hasMixed ||= !isCurrent();
    if (hasMixed) throw new DocumentChangedError();
    return page;
  };
  return {
    ...context,
    requestRaster: (request) => held(request.docId, context.requestRaster(request)),
    requestLayout: (request) => held(request.docId, context.requestLayout(request)),
    // Recognition photographs the open document too, page by page.
    recognizeText: (asked, ...rest) => held(asked, context.recognizeText(asked, ...rest)),
  };
}
