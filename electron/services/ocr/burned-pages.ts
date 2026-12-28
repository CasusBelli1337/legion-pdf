/**
 * Reading redacted pages back: the text layer of a redaction, and the rule
 * that it can only ever come from pixels the marks already destroyed.
 *
 * Recognition is handed the BURNED pictures and nothing else – no document id
 * it could render from, no original page. Each picture is copied with its bars
 * painted to paper (core/redact/recognition-copy.ts) so the words beside a bar
 * read correctly, and no word may be written where a bar is.
 */

import type { PixelBox } from '@core/ocr';
import { recognitionCopy } from '@core/redact';
import type { BurnedPage, PixelRect } from '@core/redact';
import { OcrService } from './ocr-service';
import type { OcrServiceDeps } from './ocr-service';

/** What the run still needs from the app; where its pictures come from is not negotiable. */
export type BurnedPageDeps = Omit<OcrServiceDeps, 'requestRaster' | 'keepClear'>;

export interface ReadBack {
  bytes: Uint8Array;
  /** Redacted pages on which nothing was left to read: they stay pictures. */
  pagesWithoutWords: number[];
}

const LANGUAGE = 'eng';

function boxOf({ x, y, width, height }: PixelRect): PixelBox {
  return { x0: x, y0: y, x1: x + width, y1: y + height };
}

function burnedPageFrom(burned: readonly BurnedPage[], page: number): BurnedPage {
  const found = burned.find((candidate) => candidate.page === page);
  if (found === undefined) {
    throw new Error(`Page ${page} has no blacked-out picture to read text from.`);
  }
  return found;
}

/** Writes an invisible text layer over the rebuilt pages, read from their burned pictures. */
export async function readBurnedPages(
  deps: BurnedPageDeps,
  request: { docId: string; bytes: Uint8Array; burned: readonly BurnedPage[]; dpi: number }
): Promise<ReadBack> {
  const { docId, bytes, burned, dpi } = request;
  const service = new OcrService({
    ...deps,
    requestRaster: ({ page }) =>
      Promise.resolve(burnedPageFrom(burned, page)).then((picture) => ({
        requestId: `redact-${page}`,
        png: recognitionCopy(picture),
        widthPx: picture.widthPx,
        heightPx: picture.heightPx,
      })),
    keepClear: (page) => burnedPageFrom(burned, page).bars.map(boxOf),
  });
  const { bytes: searchable, detail } = await service.run(docId, bytes, {
    pages: burned.map((picture) => picture.page),
    language: LANGUAGE,
    dpi,
  });
  const pagesWithoutWords = detail.pagesOcred.filter((_page, at) => detail.wordsPerPage[at] === 0);
  return { bytes: searchable, pagesWithoutWords };
}
