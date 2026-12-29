/**
 * Combine several PDFs into one, in the order the user arranged them.
 * Each file's own outline is nested under a top-level bookmark named after the
 * file, and page rotations ride along with the copied pages (F-2 acceptance).
 */

import type { BookmarkNode, MergePagesDetail, OpResult } from '@shared/types';
import { readOutline } from './bookmarks-read';
import { writeOutline } from './bookmarks-write';
import { attachmentNotes } from './attachments';
import { copyPagesAndForm } from './form-carry';
import { createPdf, finish, loadPdf, type ProgressReporter } from './pdf-io';
import { settleCopiedPages } from './scrub-copied';
import { settleStowawayPages, tagSourcePages } from './scrub-pages';

/** One input file, already read into memory by the caller (core does no file IO). */
export interface MergeSourceDocument {
  /** Shown to the user and used as the top-level bookmark title. */
  name: string;
  bytes: Uint8Array;
}

export interface MergeSettings {
  preserveBookmarks: boolean;
  /**
   * A top-level bookmark named after each file, with that file's own outline
   * under it. Off keeps each file's own bookmarks at the top level instead —
   * turning the per-file entries off must never drop the files' bookmarks.
   */
  bookmarkEachFile?: boolean;
}

/**
 * The extensions a combined file can arrive with (PDFs, and what the convert
 * lane turns into PDF pages). Only these are cut, so "Exhibit 3.2" stays whole.
 */
const FILE_EXTENSION =
  /\.(pdf|docx?|rtf|odt|txt|md|html?|xlsx?|csv|pptx?|png|jpe?g|gif|bmp|tiff?|webp|heic)$/i;

export function bookmarkTitle(name: string): string {
  const trimmed = name.trim().replace(FILE_EXTENSION, '').trim();
  return trimmed.length > 0 ? trimmed : 'Untitled document';
}

function fileEntries(
  name: string,
  offset: number,
  ownOutline: BookmarkNode[],
  bookmarkEachFile: boolean
): BookmarkNode[] {
  const shifted = shiftPages(ownOutline, offset);
  if (!bookmarkEachFile) return shifted;
  return [{ title: bookmarkTitle(name), page: offset + 1, children: shifted }];
}

function shiftPages(tree: readonly BookmarkNode[], offset: number): BookmarkNode[] {
  return tree.map((node) => ({
    ...node,
    page: node.page + offset,
    children: shiftPages(node.children, offset),
  }));
}

/**
 * Combines `sources` head to tail. Throws before writing anything if the list
 * is empty or a file will not open — never returns a one-page "success".
 */
export async function mergeDocuments(
  sources: readonly MergeSourceDocument[],
  settings: MergeSettings,
  onProgress?: ProgressReporter
): Promise<OpResult<MergePagesDetail>> {
  if (sources.length === 0) {
    throw new RangeError('Combining needs at least one file – nothing was selected.');
  }
  const loaded = await Promise.all(
    sources.map(async (source) => {
      const document = await loadPdf(source.bytes, `file "${source.name}"`);
      return { name: source.name, document, pageCount: document.getPageCount() };
    })
  );
  const totalPages = loaded.reduce((total, source) => total + source.pageCount, 0);
  const merged = await createPdf();
  const perSourcePages: number[] = [];
  const outline: BookmarkNode[] = [];
  let fieldsRenamed = 0;

  for (const [position, source] of loaded.entries()) {
    const offset = merged.getPageCount();
    // One source at a time: a link inside a file must point at that file's own
    // copied page, never drag a second, hidden copy of it in (scrub-pages.ts).
    tagSourcePages(source.document);
    const indices = source.document.getPageIndices();
    const copied = await copyPagesAndForm(merged, source.document, indices, position + 1);
    copied.pages.forEach((page) => merged.addPage(page));
    fieldsRenamed += copied.fieldsRenamed;
    settleStowawayPages(merged);
    perSourcePages.push(source.pageCount);
    outline.push(
      ...fileEntries(
        source.name,
        offset,
        readOutline(source.document),
        settings.bookmarkEachFile ?? true
      )
    );
    onProgress?.(merged.getPageCount(), totalPages);
  }

  // Every source is in: cut what no page shows and trim each page's resources.
  settleCopiedPages(merged);
  if (settings.preserveBookmarks) writeOutline(merged, outline);
  const notes = loaded.flatMap(({ document, name }) => attachmentNotes(document, name));
  const detail = { perSourcePages, fieldsRenamed, notes };
  return finish(merged, totalPages, totalPages, detail, 'combined document');
}
