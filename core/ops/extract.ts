/**
 * Pull a selection of pages into a new document, optionally removing them from
 * the source. `bytes` is the EXTRACTED document; the source (changed only when
 * `removeFromSource` is set) rides along in `detail` so the caller can swap the
 * store's copy in one step.
 */

import type { ExtractOptions, ExtractPagesDetail, OpResult } from '@shared/types';
import { normalizePages, survivingPages } from './page-selection';
import { finish, loadPdf, savePdf, sealResult, type ProgressReporter } from './pdf-io';
import { attachmentNotes } from './attachments';
import { rebuildFromPages } from './rebuild';

export async function extractPages(
  bytes: Uint8Array,
  options: ExtractOptions,
  onProgress?: ProgressReporter,
  sourceName?: string
): Promise<OpResult<ExtractPagesDetail>> {
  const source = await loadPdf(bytes);
  const pagesIn = source.getPageCount();
  const pages = normalizePages(options.pages, pagesIn, 'page selection');

  const extracted = await rebuildFromPages(source, pages, onProgress);
  const extractedBytes = await savePdf(extracted.document, 'extracted document');

  const detail: ExtractPagesDetail = {
    sourceBytes: bytes,
    sourcePageCount: pagesIn,
    extractedPages: pages,
    notes: [
      ...extracted.notes.map((note) => `Extracted pages – ${note}`),
      ...attachmentNotes(source, sourceName),
    ],
  };

  if (options.removeFromSource) {
    const survivors = survivingPages(pages, pagesIn);
    const remainder = await rebuildFromPages(source, survivors);
    detail.notes.push(...remainder.notes.map((note) => `Remaining pages – ${note}`));
    const checked = await finish(
      remainder.document,
      pagesIn,
      survivors.length,
      undefined,
      'remaining document'
    );
    detail.sourceBytes = checked.bytes;
    detail.sourcePageCount = checked.pagesOut;
  }

  return sealResult(extractedBytes, pagesIn, pages.length, detail, 'extracted document');
}
