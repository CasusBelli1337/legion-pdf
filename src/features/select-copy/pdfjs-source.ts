/**
 * The only file in this lane that knows pdfjs exists. Everything else works on
 * plain numbers, which is what makes the classifier testable without a PDF.
 *
 * INDEXING ASSUMPTION — this must agree with the viewer lane. `data-item-index`
 * on a text-layer span is the index into the array `getTextContent()` returned,
 * counting marked-content entries. pdfjs renders no span for those entries, so
 * they are kept here as empty placeholders rather than filtered out: dropping
 * them would shift every later index by one and mis-role half the page.
 */

import type { PdfRect } from '@shared/types';
import { itemSpan, spanIsUnseen } from '@shared/unseen-text';
import { atOrigin, originOf, transformFromOrigin } from '../../lib/layout/page-origin';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import type { PageItemSource } from './engine';
import type { TextItemLike } from './item-geometry';
import type { PageInput } from './page-classifier';

/** Holds an index that pdfjs did not render a span for. */
const PLACEHOLDER: TextItemLike = { str: '', transform: [1, 0, 0, 1, 0, 0], width: 0, height: 0 };

function isTextItem(entry: unknown): entry is TextItemLike {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    typeof (entry as TextItemLike).str === 'string' &&
    Array.isArray((entry as TextItemLike).transform)
  );
}

export function toTextItems(items: readonly unknown[]): TextItemLike[] {
  return items.map((entry) =>
    isTextItem(entry)
      ? {
          str: entry.str,
          transform: entry.transform,
          width: typeof entry.width === 'number' ? entry.width : 0,
          height: typeof entry.height === 'number' ? entry.height : 0,
        }
      : PLACEHOLDER
  );
}

/**
 * The glyphs nobody can see on a page, asked of main once per page (R3-H2):
 * Copy leaves text on them out, the same rule the exports use. Page by page,
 * because waiting for the whole of a 500-page file left the first page's line
 * numbers selectable for its first four seconds. Null when main could not answer,
 * or could not judge the page: then its text is not copied, and is asked about again.
 */
function unseenLoader(docId: string): (page: number) => Promise<readonly PdfRect[] | null> {
  const asked = new Map<number, Promise<readonly PdfRect[] | null>>();
  return (page) => {
    const known = asked.get(page);
    if (known !== undefined) return known;
    const pending = Promise.resolve()
      .then(() => window.librarius.ops.unseenText(docId, [page]))
      .then((pages) => pages.find((each) => each.page === page))
      .then((found) => (found === undefined || found.unreadable ? null : found.boxes))
      .catch(() => null);
    asked.set(page, pending);
    void pending.then((boxes) => {
      if (boxes === null) asked.delete(page);
    });
    return pending;
  };
}

/** Text nobody can see becomes a placeholder: the indices the text layer uses stay put. */
export function withoutUnseen(
  items: readonly TextItemLike[],
  unseen: readonly PdfRect[]
): TextItemLike[] {
  if (unseen.length === 0) return [...items];
  return items.map((item) =>
    item.str.trim().length > 0 && spanIsUnseen(itemSpan(item), unseen) ? PLACEHOLDER : item
  );
}

/** A page source backed by an open pdfjs document. */
export function createPdfjsSource(
  document: PDFDocumentProxy,
  docId: string,
  loadPlacer?: PageItemSource['loadPlacer']
): PageItemSource {
  const unseenOn = unseenLoader(docId);
  return {
    docId,
    pageCount: document.numPages,
    ...(loadPlacer === undefined ? {} : { loadPlacer }),
    async loadPage(page: number): Promise<PageInput> {
      const pdfPage = await document.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const content = await pdfPage.getTextContent();
      const origin = originOf(pdfPage.view);
      const unseen = await unseenOn(page);
      const items = withoutUnseen(toTextItems(content.items), unseen ?? []);
      return {
        page,
        unchecked: unseen === null,
        // The classifier measures from the page's corner; a box that starts elsewhere is moved to it.
        items: atOrigin(origin)
          ? items
          : items.map((item) => ({
              ...item,
              transform: transformFromOrigin(item.transform, origin),
            })),
        size: { width: viewport.width, height: viewport.height },
      };
    },
  };
}
