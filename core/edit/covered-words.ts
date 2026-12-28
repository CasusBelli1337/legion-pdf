/**
 * The words a cover box takes off the page, read before they go: one phrase
 * per line under the box, as a reader would read it. Cover and retype then
 * looks for them in the bookmarks and tooltips (word-copies.ts).
 */

import type { PDFDocument } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { worthFinding } from './copy-phrases';
import { decoderFor, readPageText } from './inspect-text';
import { COVERAGE_THRESHOLD, isCovered } from './rewrite-shows';
import { commonest, groupLines, type PlacedGlyph } from './text-lines';

/** Invisible and clipping text are words too here: a recognised scan's words are exactly those. */
function asSeen(glyph: PlacedGlyph): PlacedGlyph {
  return glyph.renderMode === 3 || glyph.renderMode === 7 ? { ...glyph, renderMode: 0 } : glyph;
}

/** The text under `rect` on `page` (1-based), line by line; lines too slight to look for are left out. */
export async function coveredWords(
  document: PDFDocument,
  page: number,
  rect: PdfRect,
  threshold = COVERAGE_THRESHOLD
): Promise<string[]> {
  const pageText = await readPageText(document, page);
  const covered = pageText.glyphs.filter((glyph) => isCovered(glyph, rect, threshold)).map(asSeen);
  const angle = commonest(covered.map((glyph) => glyph.angle)) ?? 0;
  const lines = groupLines(covered, angle, decoderFor(pageText.codecs));
  return lines.map((line) => line.text.trim()).filter(worthFinding);
}
