/**
 * The two bookmark operations the IPC layer calls: read the outline tree, and
 * replace it. Reading and writing the raw /Outlines dictionaries lives in
 * bookmarks-read.ts and bookmarks-write.ts.
 */

import type { PDFDocument } from 'pdf-lib';
import { insertInPageOrder } from '@shared/bookmark-order';
import type { BookmarkNode, OpResult } from '@shared/types';
import { readOutline, type OutlineNode } from './bookmarks-read';
import { writeOutline } from './bookmarks-write';
import { finish, loadPdf } from './pdf-io';

/**
 * Files one top-level bookmark in page order, inside an op that is already
 * changing the document (an exhibit stamp, a slip sheet), so the stamp and its
 * bookmark are one change and one Undo. A bookmark with the same title on the
 * same page is already there, so a second copy is not added.
 */
export function addOutlineEntry(document: PDFDocument, title: string, page: number): void {
  const clean = title.trim();
  if (clean.length === 0) throw new RangeError('A bookmark needs a title.');
  const tree = readOutline(document);
  if (tree.some((node) => !node.noTarget && node.title === clean && node.page === page)) return;
  writeOutline(document, insertInPageOrder(tree, { title: clean, page, children: [] }));
}

/** The document's outline, or an empty array when it has no bookmarks. */
export async function getBookmarks(bytes: Uint8Array): Promise<BookmarkNode[]> {
  const document = await loadPdf(bytes);
  // The source dictionaries belong to the PDF and must never cross IPC.
  function panelNode(node: OutlineNode): BookmarkNode {
    const { title, page, children, noTarget } = node;
    return { title, page, children: children.map(panelNode), ...(noTarget ? { noTarget } : {}) };
  }
  return readOutline(document).map(panelNode);
}

/**
 * Replaces the whole outline. An empty tree removes every bookmark — that is a
 * real instruction, not a collapsed window, so it is allowed.
 */
export async function setBookmarks(
  bytes: Uint8Array,
  tree: readonly BookmarkNode[]
): Promise<OpResult> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  writeOutline(document, tree);
  return finish(document, pagesIn, pagesIn, undefined, 'document with new bookmarks');
}
