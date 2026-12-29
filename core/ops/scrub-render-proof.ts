/**
 * The proof that a removal took nothing a reader could see: every page that
 * was changed is drawn as it was and as it is now, at printer resolution, and
 * the two pictures must be the same – with the page's comments, stamps and
 * form fields drawn, and without them.
 *
 * "The same" is exact equality, with two stated allowances and no others:
 *   - a difference of at most UNSEEABLE_LEVELS of 255 in a channel (the
 *     threshold of scrub-render-pixels.ts) is no difference a reader sees;
 *     the largest difference found is reported, so "identical" is only said
 *     when it was zero;
 *   - the specks of removed text of 1pt or less are expected to go.
 *
 * A page that fails, or cannot be drawn, is reported to the caller, which
 * puts that page back exactly as it was. So nothing that shows in Legion
 * PDF's drawing of a page can be removed by this tool: the removal is undone
 * unless the picture is unchanged.
 */

import { PDFArray, PDFName, type PDFDocument } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { throwIfTooLarge } from '../streams/decode-capped';
import { UNSEEABLE_LEVELS, difference, pixelsOf, type PagePicture } from './scrub-render-pixels';
import {
  PROOF_DPI,
  RenderCancelledError,
  throwIfCancelled,
  type DrawnFile,
  type DrawnFor,
  type DrawnWith,
  type RenderRun,
} from './scrub-render-port';
import { SheetError, sheetOf, sheetPages } from './scrub-render-sheet';

export const PROOF_PHASE = 'Proving the removals by drawing each changed page';

/** One changed page: what it drew before, and where a change is allowed. */
export interface ChangedPage {
  pageNumber: number;
  /** The page's drawing instructions before the removal. */
  original: Uint8Array;
  crop: PdfRect;
  rotation: number;
  userUnit?: number;
  /** User-space boxes of removed text of 1pt or less. */
  specks: PdfRect[];
}

export interface DrawnProof {
  /** Pages whose picture changed, or that could not be drawn: to be put back. */
  failed: number[];
  /** Pages drawn and found unchanged. */
  proved: number[];
  /** The largest difference, in levels of 255, on any proved page: 0 means identical. */
  largest: number;
  /** Of the failed pages, those that could not be drawn at all (their picture is not known). */
  undrawn: number[];
  /** A proved page held removed text of 1pt or less, whose place was left out of the comparison. */
  specks: boolean;
}

const BATCH = 8;

function hasAnnotations(document: PDFDocument, pageNumber: number): boolean {
  const annots = document.getPage(pageNumber - 1).node.lookup(PDFName.of('Annots'));
  return annots instanceof PDFArray && annots.size() > 0;
}

/** The largest difference between the two pictures, or null when a reader could see one. */
function unchanged(page: ChangedPage, before: PagePicture, after: PagePicture): number | null {
  const { widthPx, heightPx } = before;
  const frame = {
    crop: page.crop,
    rotation: page.rotation,
    widthPx,
    heightPx,
    scale: (PROOF_DPI / 72) * (page.userUnit ?? 1),
  };
  const allowed = page.specks.flatMap((area) => {
    const box = pixelsOf(frame, area, 2);
    return box === null ? [] : [box];
  });
  const found = difference(before, after, UNSEEABLE_LEVELS, allowed);
  return found.count === 0 ? found.largest : null;
}

/** One way to draw a page: with its comments or without, as the screen shows it or as it prints. */
type Way = readonly [DrawnWith, DrawnFor];

async function provePage(
  file: DrawnFile,
  page: ChangedPage,
  index: number,
  ways: readonly Way[]
): Promise<number | null> {
  // In the sheet the "changed" copy carries the instructions the page had BEFORE the removal.
  const { asIs: after, changed: before } = sheetPages(index);
  let largest = 0;
  for (const [annotations, layers] of ways) {
    const same = unchanged(
      page,
      await file.picture(before, PROOF_DPI, annotations, layers),
      await file.picture(after, PROOF_DPI, annotations, layers)
    );
    if (same === null) return null;
    largest = Math.max(largest, same);
  }
  return largest;
}

/**
 * A document that still has layers can show one picture on screen and another
 * on paper, so its pages are drawn both ways; a document without layers has
 * one picture.
 */
function waysFor(document: PDFDocument, pageNumber: number): Way[] {
  const annotations: DrawnWith[] = hasAnnotations(document, pageNumber)
    ? ['none', 'all']
    : ['none'];
  const layers: DrawnFor[] = document.catalog.has(PDFName.of('OCProperties'))
    ? ['screen', 'print']
    : ['screen'];
  return annotations.flatMap((with_) => layers.map((drawnFor): Way => [with_, drawnFor]));
}

async function proveBatch(
  document: PDFDocument,
  batch: readonly ChangedPage[],
  run: RenderRun,
  proof: DrawnProof,
  step: () => void
): Promise<void> {
  const variants = batch.map(({ pageNumber, original }) => ({ pageNumber, content: original }));
  const commented = batch.some((page) => hasAnnotations(document, page.pageNumber));
  const file = await run.port.open(await sheetOf(document, variants, commented));
  try {
    for (const [index, page] of batch.entries()) {
      throwIfCancelled(run);
      const ways = waysFor(document, page.pageNumber);
      const largest = await provePage(file, page, index, ways).catch((error: unknown) => {
        if (error instanceof RenderCancelledError) throw error;
        throwIfTooLarge(error);
        proof.undrawn.push(page.pageNumber);
        return null;
      });
      if (largest === null) proof.failed.push(page.pageNumber);
      else {
        proof.proved.push(page.pageNumber);
        proof.largest = Math.max(proof.largest, largest);
        proof.specks ||= page.specks.length > 0;
      }
      step();
    }
  } finally {
    await file.close();
  }
}

/**
 * Draws every changed page before and after. The document must already hold
 * the removal, with each page's resources still as they were before it.
 */
export async function proveByDrawing(
  document: PDFDocument,
  pages: readonly ChangedPage[],
  run: RenderRun
): Promise<DrawnProof> {
  const proof: DrawnProof = { failed: [], proved: [], largest: 0, specks: false, undrawn: [] };
  let done = 0;
  const step = (): void => {
    done += 1;
    run.onProgress?.(done, pages.length, PROOF_PHASE);
  };
  try {
    for (let start = 0; start < pages.length; start += BATCH) {
      await proveBatch(document, pages.slice(start, start + BATCH), run, proof, step);
    }
  } catch (error) {
    if (!(error instanceof SheetError)) throw error;
    // The pages cannot be drawn at all: nothing is proved, so everything goes back.
    const settled = new Set([...proof.failed, ...proof.proved]);
    for (const page of pages) {
      if (settled.has(page.pageNumber)) continue;
      proof.failed.push(page.pageNumber);
      proof.undrawn.push(page.pageNumber);
    }
  }
  return proof;
}
