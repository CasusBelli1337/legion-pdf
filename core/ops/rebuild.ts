/**
 * Rebuilding a document from a subset of its pages.
 *
 * Why rebuild instead of `removePage`: pdf-lib's writer serializes every object
 * still in the context, so a page detached from the page tree keeps its content
 * stream in the saved file. A deleted privileged page that is still readable in
 * the bytes is exactly the failure this app exists to prevent, so delete,
 * extract, and split all copy the SURVIVING pages into a fresh document —
 * pdf-lib's copier only follows what those pages actually reference.
 */

import type { PDFDocument } from 'pdf-lib';
import { readOutline, type OutlineNode } from './bookmarks-read';
import { writeOutline } from './bookmarks-write';
import { copyPagesWithForm } from './form-carry';
import { createPdf, type ProgressReporter } from './pdf-io';
import { toZeroBased } from './page-selection';
import { UnreadableKeptPageError, isolationNote, settleCopiedPages } from './scrub-copied';
import { tagSourcePages } from './scrub-pages';
import { countOf } from '@shared/plural';

/**
 * Re-points an outline at a new page order. Bookmarks whose page did not
 * survive are dropped and their children promoted, so a subtree is never lost
 * because its heading page went away.
 */
export function remapBookmarks(
  tree: readonly OutlineNode[],
  pageMap: ReadonlyMap<number, number> | undefined,
  unknownTargets: 'keep' | ((count: number) => void) = 'keep'
): OutlineNode[] {
  let omitted = 0;
  function visit(node: OutlineNode): OutlineNode[] {
    const children = node.children.flatMap(visit);
    if (node.noTarget) {
      if (unknownTargets === 'keep') return [{ ...node, children }];
      if (node.unresolved) {
        omitted += 1;
        return children;
      }
      return children.length ? [{ ...node, children }] : [];
    }
    const page = pageMap === undefined ? node.page : pageMap.get(node.page);
    return page === undefined ? children : [{ title: node.title, page, children }];
  }
  const kept = tree.flatMap(visit);
  if (omitted > 0 && unknownTargets !== 'keep') unknownTargets(omitted);
  return kept;
}

/** old 1-based page → new 1-based position, first occurrence wins. */
function pageMapFor(pages: readonly number[]): Map<number, number> {
  const map = new Map<number, number>();
  pages.forEach((page, index) => {
    if (!map.has(page)) map.set(page, index + 1);
  });
  return map;
}

export interface RebuiltDocument {
  document: PDFDocument;
  /** Receipt sentences: kept pages that could not be read exactly. */
  notes: string[];
}

/** Source page numbers of the new document's pages `numbers` (1-based both). */
function sourcePagesOf(pages: readonly number[], numbers: readonly number[]): number[] {
  return numbers.map((number) => pages[number - 1] ?? number);
}

/**
 * A new document holding `pages` (1-based, in the given order) with rotations,
 * annotations, and a remapped outline carried over. Refuses when a kept page's
 * instructions cannot be decoded while other pages are left out: its resources
 * might still carry theirs.
 */
export async function rebuildFromPages(
  source: PDFDocument,
  pages: readonly number[],
  onProgress?: ProgressReporter
): Promise<RebuiltDocument> {
  if (pages.length === 0) {
    throw new Error('Rebuilding was asked for zero pages – refusing to write an empty document.');
  }
  const rebuilt = await createPdf();
  // A link to a page that is not kept must not copy that page in with it.
  tagSourcePages(source);
  const copied = await copyPagesWithForm(rebuilt, source, toZeroBased(pages));
  copied.forEach((page, index) => {
    rebuilt.addPage(page);
    onProgress?.(index + 1, pages.length);
  });
  const settled = settleCopiedPages(rebuilt);
  const leftOut = new Set(pages).size < source.getPageCount();
  if (leftOut && settled.unparsedPages.length > 0) {
    throw new UnreadableKeptPageError(sourcePagesOf(pages, settled.unparsedPages));
  }
  if (rebuilt.getPageCount() !== pages.length) {
    throw new Error(
      `Rebuilding produced ${countOf(rebuilt.getPageCount(), 'page')} instead of ${pages.length}.`
    );
  }
  const note = leftOut ? isolationNote(sourcePagesOf(pages, settled.isolatedPages)) : null;
  const notes = note === null ? [] : [note];
  const report = (count: number): void => {
    // A web address, or a page that cannot be told: nothing says it belongs to a page that stays.
    const why = count === 1 ? 'it does not lead' : 'they do not lead';
    notes.push(
      `${countOf(count, 'bookmark')} ${count === 1 ? 'was' : 'were'} left out because ${why} to a page of this document.`
    );
  };
  writeOutline(
    rebuilt,
    remapBookmarks(readOutline(source), pageMapFor(pages), leftOut ? report : 'keep')
  );
  return { document: rebuilt, notes };
}
