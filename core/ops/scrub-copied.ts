/**
 * Everything that has to happen after pages are copied into a new document,
 * in one place, so Delete, Extract, Split, Insert, Combine and Redact cannot
 * drift apart:
 *   1. stray copies of pages are re-pointed or cut (scrub-pages.ts);
 *   2. notes, widgets and form fields no kept page shows are cut
 *      (scrub-annots.ts) – a removed page's answers stay behind otherwise;
 *   3. every page gets resources holding only what its content uses
 *      (scrub-resources.ts) – with one shared /Resources (LibreOffice, FPDF)
 *      a removed page's pictures, forms and fonts stay behind otherwise.
 *   4. layers no page uses any more leave the layer list (layer-carry.ts).
 * The save sweep then drops whatever nothing reaches.
 */

import type { PDFDocument, PDFRef } from 'pdf-lib';
import { cutOrphanAnnotations } from './scrub-annots';
import { settleLayers } from './layer-carry';
import { settleStowawayPages } from './scrub-pages';
import { pagesPhrase } from '@shared/page-phrase';
import { trimPageResources } from './scrub-resources';

export interface CopiedPagesSettled {
  /** Pages whose instructions could not be decoded: their resources were left whole. */
  unparsedPages: number[];
  /** Pages read only by the names they mention (scrub-resources-isolate.ts). */
  isolatedPages: number[];
}

export function settleCopiedPages(
  document: PDFDocument,
  rebuiltPages: ReadonlyMap<number, PDFRef> = new Map()
): CopiedPagesSettled {
  settleStowawayPages(document, rebuiltPages);
  cutOrphanAnnotations(document);
  const { unparsedPages, isolatedPages } = trimPageResources(document);
  settleLayers(document);
  return { unparsedPages, isolatedPages };
}

function pronouns(pages: readonly number[]): { it: string; its: string } {
  return pages.length === 1 ? { it: 'it', its: 'its' } : { it: 'them', its: 'their' };
}

/** The receipt's sentence for kept pages that could not be read exactly; null when none. */
export function isolationNote(pages: readonly number[]): string | null {
  if (pages.length === 0) return null;
  const { it, its } = pronouns(pages);
  // Only what is proven (R4-H2): a name the instructions seem to use is kept,
  // and in the part that cannot be read exactly that may be the removed pages'.
  return (
    `Could not check ${pagesPhrase(pages)} exactly. ${pages.length === 1 ? 'It was' : 'They were'} kept ` +
    `with every picture and font ${its} drawing instructions may name, so ${it} may still hold ` +
    `pictures of the removed pages. Look ${it} over, or redact ${it}, before the file goes out.`
  );
}

/**
 * A kept page whose instructions cannot even be decoded: its resources may
 * still hold the removed pages' pictures, so nothing is written.
 */
export class UnreadableKeptPageError extends Error {
  constructor(readonly pages: readonly number[]) {
    const { it } = pronouns(pages);
    super(
      `Nothing was changed: ${pagesPhrase(pages)} could not be read, so the pictures and text ` +
        `of the pages being removed could not be kept apart from ${it}. Redact ` +
        `${pagesPhrase(pages)} first (Redact turns a page into a picture), then try again.`
    );
    this.name = 'UnreadableKeptPageError';
  }
}
