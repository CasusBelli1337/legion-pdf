/**
 * Split one document into several by page range. Non-destructive: the returned
 * `bytes` are the untouched source and the new documents live in `detail.parts`,
 * matching the IPC contract for `ops:split`.
 *
 * `pagesOut` is the TOTAL pages written across all parts, which can exceed
 * `pagesIn` when ranges overlap. Every part is re-opened and counted before the
 * result is handed back.
 */

import { RangeCollapseError } from '@shared/types';
import type { OpResult, SplitPartsDetail } from '@shared/types';
import { parsePageRanges } from './page-selection';
import { finish, loadPdf, type ProgressReporter } from './pdf-io';
import { attachmentNotes } from './attachments';
import { rebuildFromPages } from './rebuild';

export async function splitByRanges(
  bytes: Uint8Array,
  ranges: readonly string[],
  onProgress?: ProgressReporter,
  sourceName?: string
): Promise<OpResult<SplitPartsDetail>> {
  const source = await loadPdf(bytes);
  const pagesIn = source.getPageCount();
  if (ranges.length === 0) {
    throw new RangeCollapseError('no ranges given', pagesIn);
  }

  const parts: Uint8Array[] = [];
  const partPageCounts: number[] = [];
  const notes = attachmentNotes(source, sourceName);

  for (const [index, spec] of ranges.entries()) {
    const pages = parsePageRanges(spec, pagesIn);
    const part = await rebuildFromPages(source, pages);
    notes.push(...part.notes.map((note) => `Part ${index + 1} – ${note}`));
    const checked = await finish(
      part.document,
      pagesIn,
      pages.length,
      undefined,
      `part ${index + 1} ("${spec}")`
    );
    parts.push(checked.bytes);
    partPageCounts.push(checked.pagesOut);
    onProgress?.(index + 1, ranges.length);
  }

  const pagesOut = partPageCounts.reduce((total, count) => total + count, 0);
  if (pagesOut === 0) throw new RangeCollapseError(ranges.join(', '), pagesIn);
  return { bytes, pagesIn, pagesOut, detail: { parts, partPageCounts, notes } };
}
