/**
 * A page that would not fit itself. The space above a paragraph cannot go
 * negative, so where two blocks sat side by side with their lines staggered
 * (a letterhead's names beside its addresses, a proof of service's check
 * boxes beside their text) each line is pushed below the one before it and
 * the page comes out a line or two longer than the paper — and its last lines
 * go to a page of their own. The arithmetic that lays the page out already
 * knows: its heights add up to more than the body holds.
 *
 * When they do, by little enough to be that, the page's GAPS give the
 * difference back: every space above a paragraph and every blank line, in
 * proportion. No line of text is made tighter; what moves is where
 * paragraphs sit between each other, by a fraction of the overrun each.
 */

import type { Paragraph } from './model';
import { contentHeight } from './page-flow';

/** More than this, points, over the body is not staggered blocks; the page is left as it is. */
const MAX_OVERRUN = 60;
/** Less than this is rounding. */
const TOLERANCE = 0.1;

function isBlank(paragraph: Paragraph): boolean {
  return paragraph.kind === 'text' && paragraph.lines.length === 0;
}

/** What the page's gaps come to: space above paragraphs, and blank lines' own height. */
function gapsOf(paragraphs: readonly Paragraph[]): number {
  return paragraphs.reduce(
    (sum, paragraph) =>
      sum +
      paragraph.spaceBeforePt +
      (isBlank(paragraph) && paragraph.kind === 'text' ? paragraph.leadingPt : 0),
    0
  );
}

/**
 * Shrinks the page's gaps until its paragraphs fit `bodyHeight`. True when it
 * did; false when the page already fits, overruns by too much, or has too
 * little gap to give.
 */
export function fitToBody(paragraphs: readonly Paragraph[], bodyHeight: number): boolean {
  const overrun = contentHeight(paragraphs) - bodyHeight;
  if (overrun <= TOLERANCE || overrun > MAX_OVERRUN) return false;
  const gaps = gapsOf(paragraphs);
  if (gaps < overrun) return false;
  const keep = 1 - overrun / gaps;
  for (const paragraph of paragraphs) {
    paragraph.spaceBeforePt *= keep;
    if (isBlank(paragraph) && paragraph.kind === 'text') paragraph.leadingPt *= keep;
  }
  return true;
}
