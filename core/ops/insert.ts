/**
 * Insert blank pages, or pages taken from another PDF, at a position.
 * Both work in place so everything already in the document survives; the blank
 * page copies the size of the page it lands next to, including the swap a
 * rotated (landscape) neighbour implies.
 */

import { visibleSize, shownFrame, pinFrame, uprightSheet } from '@core/page-frame';
import type { InsertBlankOptions, InsertFromDetail, OpResult } from '@shared/types';
import { attachmentNotes } from './attachments';
import { copyPagesAndForm } from './form-carry';
import { normalizePages } from './page-selection';
import {
  UnreadableKeptPageError,
  isolationNote,
  settleCopiedPages,
  type CopiedPagesSettled,
} from './scrub-copied';
import { tagSourcePages } from './scrub-pages';
import { finish, loadPdf, type ProgressReporter } from './pdf-io';

const MAX_BLANK_PAGES = 500;

/** Options as core sees them: the caller has already read the file off disk. */
export interface InsertFromSettings {
  atPage: number;
  sourceBytes: Uint8Array;
  sourceName?: string;
  /** Omit to insert every page of the source. */
  sourcePages?: number[];
}

function assertInsertPosition(atPage: number, pageCount: number): number {
  if (!Number.isInteger(atPage) || atPage < 1 || atPage > pageCount + 1) {
    throw new RangeError(
      `Pages can go in at positions 1 through ${pageCount + 1} of this document, not ${atPage}.`
    );
  }
  return atPage - 1;
}

export async function insertBlankPages(
  bytes: Uint8Array,
  options: InsertBlankOptions
): Promise<OpResult> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const index = assertInsertPosition(options.atPage, pagesIn);
  if (!Number.isInteger(options.count) || options.count < 1 || options.count > MAX_BLANK_PAGES) {
    throw new RangeError(
      `Insert between 1 and ${MAX_BLANK_PAGES} blank pages, not ${options.count}.`
    );
  }

  const size = options.size ?? visibleSize(document.getPage(Math.min(index, pagesIn - 1)));

  for (let added = 0; added < options.count; added += 1) {
    uprightSheet(document.insertPage(index + added, [size.width, size.height]), size);
  }
  return finish(document, pagesIn, pagesIn + options.count, undefined, 'document with blank pages');
}

/**
 * Pages of the inserted file that could not be read: when only some of its
 * pages go in, one that cannot be decoded refuses the insert (it may carry the
 * others' pictures), and one read only by its names is said in the receipt.
 * Numbers are the inserted file's own.
 */
function insertedPageNotes(
  settled: CopiedPagesSettled,
  index: number,
  wanted: readonly number[],
  sourceCount: number
): string[] {
  if (wanted.length >= sourceCount) return [];
  const ofSource = (pages: readonly number[]): number[] =>
    pages
      .filter((page) => page > index && page <= index + wanted.length)
      .map((page) => wanted[page - index - 1] ?? page);
  const undecodable = ofSource(settled.unparsedPages);
  if (undecodable.length > 0) throw new UnreadableKeptPageError(undecodable);
  const note = isolationNote(ofSource(settled.isolatedPages));
  return note === null ? [] : [note];
}

export async function insertPagesFrom(
  bytes: Uint8Array,
  settings: InsertFromSettings,
  onProgress?: ProgressReporter
): Promise<OpResult<InsertFromDetail>> {
  const document = await loadPdf(bytes);
  const source = await loadPdf(settings.sourceBytes, 'file being inserted');
  const pagesIn = document.getPageCount();
  const index = assertInsertPosition(settings.atPage, pagesIn);

  const sourceCount = source.getPageCount();
  const wanted =
    settings.sourcePages === undefined
      ? source.getPageIndices().map((zeroBased) => zeroBased + 1)
      : normalizePages(settings.sourcePages, sourceCount, 'pages to insert');

  const frames = wanted.map((page) => shownFrame(source.getPage(page - 1)));
  // A link on an inserted page must not bring the rest of that file with it.
  tagSourcePages(source);
  // The inserted file is the second form in this one, as in a two-file combine.
  const { pages: copied, fieldsRenamed } = await copyPagesAndForm(
    document,
    source,
    wanted.map((page) => page - 1),
    2
  );
  copied.forEach((page, offset) => {
    const frame = frames[offset];
    if (!frame) throw new Error('An inserted page has no visible area.');
    pinFrame(page, frame);
    document.insertPage(index + offset, page);
    onProgress?.(offset + 1, copied.length);
  });
  const notes = insertedPageNotes(settleCopiedPages(document), index, wanted, sourceCount);
  notes.push(...attachmentNotes(source, settings.sourceName ?? 'the inserted document'));
  const detail = { fieldsRenamed, notes };
  return finish(document, pagesIn, pagesIn + wanted.length, detail, 'document with new pages');
}
