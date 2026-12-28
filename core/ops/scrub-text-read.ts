/**
 * One page read for text nobody can see: its drawing instructions joined into
 * one stream, every glyph placed, every paint walked, and a verdict on each
 * glyph. The removal (scrub-text.ts) and the export's "unseen" rule
 * (scrub-text-unseen.ts) both start here, so they cannot disagree about what
 * is hidden.
 */

import type { PDFDocument, PDFPage } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { contentStreamsOf, resourcesOf } from '../edit/page-resources';
import { joinStreams, type JoinedStreams } from '../edit/remove-text-in-rect';
import { scanText } from '../edit/text-runs';
import type { LayerState } from './scrub-layers-state';
import type { RenderBook } from './scrub-render-book';
import { withFinding } from './scrub-render-verdicts';
import { classifyPage, type PageVerdicts } from './scrub-text-classify';
import { facesOf, type Faces } from './scrub-text-faces';
import { intersect } from './scrub-text-geometry';
import { paintResourcesOf } from './scrub-text-resources';
import { walkPaint } from './scrub-text-walk';
import { throwIfTooLarge } from '@core/streams/decode-capped';

export interface PageReading {
  page: PDFPage;
  joined: JoinedStreams;
  verdicts: PageVerdicts;
  /** What the page's fonts say about their glyphs. */
  faces: Faces;
  /** The visible page: the crop box within the media box. */
  crop: PdfRect;
}

function visibleArea(page: PDFPage): PdfRect {
  return intersect(page.getCropBox(), page.getMediaBox());
}

/**
 * Reads one page (1-based). `layers` is given only by a caller that wants to
 * know which text sits on a switched-off layer; it changes no verdict. `book`
 * holds what drawing the page showed (scrub-render-test.ts): a finding for
 * this page, as it is now, is laid over the reading.
 */
export async function readPage(
  document: PDFDocument,
  pageNumber: number,
  layers?: LayerState,
  book?: RenderBook
): Promise<PageReading> {
  const page = document.getPage(pageNumber - 1);
  const resources = page.node.Resources();
  const text = await resourcesOf(resources);
  const joined = joinStreams(contentStreamsOf(page, pageNumber));
  const scan = scanText(joined.bytes, text);
  const crop = visibleArea(page);
  const faces = facesOf(resources);
  const read = classifyPage({
    shows: scan.shows,
    approximate: scan.approximate,
    walk: walkPaint(joined.bytes, await paintResourcesOf(resources, 0, layers)),
    crop,
    fonts: new Set(text.fonts.keys()),
    faces,
  });
  const verdicts = withFinding(read, book?.get(pageNumber, joined.bytes) ?? null);
  return { page, joined, verdicts, faces, crop };
}

/**
 * A page this can act on, or null. A page whose instructions could not be
 * followed is never rewritten: what was placed on it may be wrong.
 */
export async function readablePage(
  document: PDFDocument,
  pageNumber: number,
  layers?: LayerState,
  book?: RenderBook
): Promise<PageReading | null> {
  try {
    const reading = await readPage(document, pageNumber, layers, book);
    return reading.verdicts.doubts.has('unreadable') ? null : reading;
  } catch (error) {
    throwIfTooLarge(error);
    return null;
  }
}
