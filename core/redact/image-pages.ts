/**
 * Rebuilding the document with the burned pages in place of the originals.
 *
 * This is the lesson core/ops/rebuild.ts already paid for, applied to the one
 * feature where getting it wrong is unforgivable: pdf-lib's writer serializes
 * every object still in the context, so replacing a page's CONTENT leaves the
 * old content stream sitting in the saved file, fully readable. The only way a
 * page's text is really gone is if the page never enters the output document at
 * all. So the surviving pages are COPIED into a fresh document — pdf-lib's
 * copier follows only what those pages reference — and each redacted page is
 * built new from nothing but its burned raster.
 *
 * The new page keeps the original media box, crop box, and /Rotate, so nothing
 * that measures the document notices the swap. Its links, form fields and
 * markup do not come across as objects: what they showed is in the picture.
 * Its sticky notes go with it: nothing of a redacted page survives, and a
 * note's icon is not page content to be burned in (the raster leaves notes
 * out). Comments on the KEPT pages that quote a redacted term are removed
 * unless the attorney chose to keep them (carry-report.ts). Every one of those
 * decisions is counted for the receipt.
 */

import { visibleFrame, pinFrame } from '@core/page-frame';
import { degrees } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import type { PdfRect, RedactCarryOver } from '@shared/types';
import {
  createPdf,
  loadPdf,
  readOutline,
  savePdf,
  settleCopiedPages,
  tagSourcePages,
  toZeroBased,
  writeOutline,
} from '@core/ops';
import type { ProgressReporter } from '@core/ops';
import { assertRasterMatchesPage, imagePlacement } from './geometry';
import { settleLayers, tagLayers } from './carry-layers';
import { carryMetadata, redactTitles } from './carry-over';
import { notCarried, notesOnRedactedPages, removeQuotingAnnotations } from './carry-report';
import { countOf } from '@shared/plural';
import { remapBookmarks } from '@core/ops/rebuild';
import { copyPagesWithForm } from '@core/ops/form-carry';
import { pagesPhrase } from '@core/ops/scrub-report';

export interface BurnedRaster {
  /** 1-based page in the SOURCE document this raster replaces. */
  page: number;
  /** PNG bytes, marks already blacked out. */
  png: Uint8Array;
  widthPx: number;
  heightPx: number;
}

export interface RebuildResult {
  bytes: Uint8Array;
  pagesIn: number;
  pagesOut: number;
  /** Info fields that were dropped because they quoted destroyed text. */
  droppedMetadata: string[];
  carryOver: RedactCarryOver;
}

export interface RebuildOptions {
  /** Terms whose every carrier is examined. */
  needles: readonly string[];
  /** The destroyed rectangles per source page, PDF user space. */
  marksByPage: ReadonlyMap<number, readonly PdfRect[]>;
  /** Keep comments, links and attachments on kept pages that quote a term. */
  keepQuotingComments: boolean;
}

async function addImagePage(
  rebuilt: PDFDocument,
  source: PDFDocument,
  raster: BurnedRaster
): Promise<PDFPage> {
  const sourcePage = source.getPage(raster.page - 1);
  const frame = visibleFrame(sourcePage);
  const { media, crop, rotation } = frame;
  assertRasterMatchesPage(raster.page, rotation, crop, raster.widthPx, raster.heightPx);

  const page = rebuilt.addPage([media.width, media.height]);
  pinFrame(page, frame);

  const image = await rebuilt.embedPng(raster.png);
  // Compressed now rather than at save: pdf-lib otherwise keeps every page's
  // decoded pixels (25 MB at 300 DPI) in memory until the whole file is written.
  await image.embed();
  const placement = imagePlacement(rotation, crop);
  page.drawImage(image, {
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    rotate: degrees(placement.rotate),
  });
  return page;
}

function assertRastersMatchPages(
  rasters: readonly BurnedRaster[],
  pageCount: number
): Map<number, BurnedRaster> {
  if (rasters.length === 0) {
    throw new Error('The rebuild was handed no burned pages – nothing would be destroyed.');
  }
  const byPage = new Map<number, BurnedRaster>();
  for (const raster of rasters) {
    if (raster.page < 1 || raster.page > pageCount) {
      throw new RangeError(`Page ${raster.page} is outside this ${pageCount}-page document.`);
    }
    if (byPage.has(raster.page)) throw new Error(`Page ${raster.page} was burned twice.`);
    if (raster.png.byteLength === 0) throw new Error(`Page ${raster.page} burned to no image.`);
    byPage.set(raster.page, raster);
  }
  return byPage;
}

/**
 * A kept page whose instructions could not be read exactly (or at all) may
 * still hold a redacted page's pictures under names it seems to use, and
 * "verified" would not be true of it (R4-C2). Redaction refuses and says how
 * to go on: redacting that page too turns it into a picture.
 */
function refuseBesideUnreadable(settled: {
  unparsedPages: number[];
  isolatedPages: number[];
}): void {
  const pages = [...new Set([...settled.unparsedPages, ...settled.isolatedPages])].sort(
    (a, b) => a - b
  );
  if (pages.length === 0) return;
  const one = pages.length === 1;
  throw new Error(
    `The redaction was NOT applied: ${pagesPhrase(pages)} could not be read exactly, so ` +
      `${one ? 'it' : 'they'} may still hold pictures of the redacted pages. Redact ` +
      `${pagesPhrase(pages)} too (Redact turns a page into a picture), then apply again. ` +
      'The original document was not changed.'
  );
}

/**
 * Every page in order: survivors copied, burned pages built new. Returns the
 * new page standing in for each burned source page, so references to the
 * destroyed original (a link from an index page) can be pointed at it instead
 * of copying the original in (scrub-pages.ts).
 */
async function assemble(
  rebuilt: PDFDocument,
  source: PDFDocument,
  byPage: Map<number, BurnedRaster>,
  onProgress?: ProgressReporter
): Promise<Map<number, PDFPage>> {
  tagSourcePages(source);
  const standIns = new Map<number, PDFPage>();
  const pageCount = source.getPageCount();
  const survivors = Array.from({ length: pageCount }, (_unused, index) => index + 1).filter(
    (page) => !byPage.has(page)
  );
  // The form travels with the kept pages (form-carry.ts): their fields stay
  // fillable, while a redacted page's boxes stay behind and its fields are cut.
  // Layers travel with them too (carry-layers.ts): a kept page's switched-off layer stays off.
  tagLayers(source, survivors);
  const copied =
    survivors.length === 0 ? [] : await copyPagesWithForm(rebuilt, source, toZeroBased(survivors));
  settleLayers(rebuilt, copied);
  let nextSurvivor = 0;
  for (let page = 1; page <= pageCount; page += 1) {
    const raster = byPage.get(page);
    if (raster === undefined) {
      const carried = copied[nextSurvivor];
      nextSurvivor += 1;
      if (carried === undefined) throw new Error(`Page ${page} was lost while rebuilding.`);
      rebuilt.addPage(carried);
    } else {
      standIns.set(page, await addImagePage(rebuilt, source, raster));
    }
    onProgress?.(page, pageCount);
  }
  const refs = new Map<number, PDFRef>([...standIns].map(([page, built]) => [page, built.ref]));
  const settled = settleCopiedPages(rebuilt, refs);
  refuseBesideUnreadable(settled);
  return standIns;
}

/**
 * Comments on the rebuilt pages go with the page; comments on the kept pages
 * that quote a redacted term go too, unless the attorney chose to keep them.
 * Every one is counted for the receipt.
 */
function removedComments(
  source: PDFDocument,
  rebuilt: PDFDocument,
  standIns: ReadonlyMap<number, PDFPage>,
  options: RebuildOptions
): RedactCarryOver['annotationsRemoved'] {
  const removed = notesOnRedactedPages(source, [...standIns.keys()]);
  if (options.keepQuotingComments) return removed;
  const kept = new Set(
    Array.from({ length: rebuilt.getPageCount() }, (_unused, index) => index + 1).filter(
      (page) => !standIns.has(page)
    )
  );
  return [...removed, ...removeQuotingAnnotations(rebuilt, options.needles, kept)];
}

/**
 * A new document in which every burned page is an image-only page and every
 * other page is carried over untouched. The page count is asserted against the
 * source before the bytes are handed back.
 */
export async function rebuildWithImagePages(
  bytes: Uint8Array,
  rasters: readonly BurnedRaster[],
  options: RebuildOptions,
  onProgress?: ProgressReporter
): Promise<RebuildResult> {
  const source = await loadPdf(bytes, 'document being redacted');
  const pagesIn = source.getPageCount();
  const byPage = assertRastersMatchPages(rasters, pagesIn);

  const rebuilt = await createPdf();
  const standIns = await assemble(rebuilt, source, byPage, onProgress);
  const annotationsRemoved = removedComments(source, rebuilt, standIns, options);
  const metadata = carryMetadata(source, rebuilt, options.needles);
  const skipped = notCarried(source, [...byPage.keys()]);
  const outline = remapBookmarks(readOutline(source), undefined, (count) => {
    skipped.push(
      `${countOf(count, 'bookmark')} that ${count === 1 ? 'does' : 'do'} not lead to a page of the document`
    );
  });
  writeOutline(rebuilt, redactTitles(outline, options.needles));

  const pagesOut = rebuilt.getPageCount();
  if (pagesOut !== pagesIn) {
    throw new Error(
      `The rebuilt document has ${countOf(pagesOut, 'page')} where the original had ${pagesIn} – ` +
        'the redaction was abandoned rather than saved.'
    );
  }
  const carryOver: RedactCarryOver = {
    annotationsRemoved,
    infoKept: metadata.copied,
    infoDropped: metadata.dropped,
    notCarried: skipped,
  };
  const output = await savePdf(rebuilt, 'redacted document');
  return { bytes: output, pagesIn, pagesOut, droppedMetadata: metadata.dropped, carryOver };
}
