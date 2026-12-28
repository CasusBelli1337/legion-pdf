/**
 * Where a selection sits on each page, as the rectangles Highlight, Comment
 * and Redact draw from.
 */

import { placeSlices } from '../../lib/glyphs/char-quads';
import type { PlacedText, RunSlice } from '../../lib/glyphs/char-quads';
import { unmappedPageText } from '../../lib/glyphs/page-text-map';
import { mergeQuadsIntoLines } from '../redact/mark-geometry';
import type { SelectionPage } from './selection-payload';
import { copiedSlices } from './copied-slices';
import type { PageSelection } from './smart-text';

export type SlicePlacer = (slices: readonly RunSlice[]) => PlacedText;

/** With no glyph positions to hand, every selected run is boxed whole. */
export function wholeRunPlacer(selection: PageSelection): SlicePlacer {
  const map = unmappedPageText(selection.page.positioned.map((entry) => entry.item));
  return (slices) => placeSlices(map, slices);
}

/**
 * One page's selected body text as line rectangles, taken from the glyphs that
 * draw the selected characters. The boxes are merged per line the same way a
 * search hit's are, so a highlight drawn over a selection has no hairline seams
 * between the words.
 *
 * A slice of nothing but spaces adds no box: pdf.js puts a blank between a
 * pleading line number and its line, and a drag down the page runs through
 * it, which stretched the highlight (or the redaction) out into the margin.
 * Blanks between words still end up inside the merged line.
 */
export function pageQuads(selection: PageSelection, place: SlicePlacer): SelectionPage {
  const slices: RunSlice[] = [];
  let text = '';
  for (const slice of copiedSlices(selection)) {
    const item = selection.page.positioned[slice.itemIndex];
    if (item === undefined) continue;
    const words = item.item.str.slice(slice.from, slice.to);
    if (words.trim() !== '') slices.push({ run: slice.itemIndex, from: slice.from, to: slice.to });
    text += words;
  }
  const placed = place(slices);
  return {
    page: selection.page.classification.page,
    text: text.trim(),
    // Text that cannot be placed (vertical writing) gets no box rather than a guessed one.
    quads: placed.unplaced ? [] : mergeQuadsIntoLines(placed.quads),
  };
}
