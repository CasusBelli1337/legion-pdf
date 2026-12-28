/**
 * Two paragraphs' line boxes must never overlap: the space between them is
 * space-before, which cannot go negative, so an overlap would push the lower
 * paragraph down the page. A lone line's box is shrunk to fit above the
 * paragraph below it; a paragraph of several lines keeps its pitch and the
 * one above it gives way; where neither is enough the paragraph is set on
 * multiple spacing if its face allows, and tightened only as the last resort.
 */

import type { LayoutFont } from '@shared/types';
import { autoSpacingOf } from './auto-spacing';
import { BASELINE_SHARE } from './model';
import type { Paragraph, TextParagraph } from './model';
import { boxOf, firstBaseline, lastBaseline } from './page-boxes';

type Fonts = Readonly<Record<string, LayoutFont>>;

/** Word will not set a line tighter than this. */
const MIN_LEADING = 1;

/** Shrinks leadings, top down, until no paragraph's box reaches into the one above. */
export function resolveOverlaps(paragraphs: Paragraph[], topOfBody: number, fonts?: Fonts): void {
  let previous: Paragraph | null = null;
  let previousBottom = topOfBody;
  for (const paragraph of paragraphs) {
    if (paragraph.kind === 'text' && paragraph.lines.length > 0) {
      const top = firstBaseline(paragraph) + BASELINE_SHARE * paragraph.leadingPt;
      if (top > previousBottom) giveWay(previous, paragraph, previousBottom, fonts);
    }
    previousBottom = boxOf(paragraph).bottom;
    previous = paragraph;
  }
}

/**
 * A first line this little, points, short of its full box is let down the
 * page by that much instead: tightening every line of the paragraph to buy a
 * fraction of a point at its top moves its last line by that fraction times
 * the lines it has.
 */
const SMALL_DEFICIT = 1;

/**
 * A paragraph of several lines whose first line sits too close under what is
 * above it for an exact box of its pitch: on multiple spacing (auto-spacing.ts)
 * its first line needs only the face's own ascent. True when that fits, and
 * the paragraph is now set that way.
 */
function setOnMultiple(current: TextParagraph, previousBottom: number, fonts?: Fonts): boolean {
  if (fonts === undefined || current.lines.length < 2) return false;
  const spacing = autoSpacingOf(current, fonts);
  if (spacing === null || firstBaseline(current) + spacing.ascentPt > previousBottom + 0.5) {
    return false;
  }
  current.autoSpacing = spacing;
  return true;
}

/**
 * The lone line above a paragraph of several lines is shortened to make the
 * room the paragraph's first line needs. Returns where the lone line ends
 * now, or null when `previous` is no such line.
 */
function shortened(previous: Paragraph | null, current: TextParagraph): number | null {
  if (previous?.kind !== 'text' || previous.lines.length !== 1 || current.lines.length < 2) {
    return null;
  }
  const room =
    lastBaseline(previous) - (firstBaseline(current) + BASELINE_SHARE * current.leadingPt);
  previous.leadingPt = Math.max(MIN_LEADING, room / (1 - BASELINE_SHARE));
  return lastBaseline(previous) - (1 - BASELINE_SHARE) * previous.leadingPt;
}

/** What a paragraph still lacks above its first line once the line above has given way. */
interface Shortfall {
  room: number;
  deficit: number;
}

function shortfallOf(
  previous: Paragraph | null,
  current: TextParagraph,
  previousBottom: number
): Shortfall {
  // The line above may be shorter now: what is left to find is measured from where it ends.
  const bottom = shortened(previous, current) ?? previousBottom;
  const room = bottom - firstBaseline(current);
  return { room, deficit: BASELINE_SHARE * current.leadingPt - room };
}

/** A paragraph of several lines keeps its pitch when the one above yields, or a hair is all it lacks. */
function keepsPitch(previous: Paragraph | null, current: TextParagraph, deficit: number): boolean {
  if (current.lines.length < 2) return false;
  return (previous?.kind === 'text' && yields(previous, current)) || deficit <= SMALL_DEFICIT;
}

/** The paragraph above when it is a single line: the one that can be shortened, and put back. */
function loneLine(previous: Paragraph | null): TextParagraph | null {
  return previous?.kind === 'text' && previous.lines.length === 1 ? previous : null;
}

/** A line box shorter than its own type is cut off at the top on screen: better not to need it. */
function isCramped(lone: TextParagraph | null): boolean {
  return lone !== null && lone.leadingPt < (lone.lines[0]?.sizePt ?? 0);
}

/**
 * The lone line above gives way; where that is not enough, or leaves it
 * cramped, the paragraph is set on multiple spacing if it can be, and
 * tightened only as the last resort.
 */
function giveWay(
  previous: Paragraph | null,
  current: TextParagraph,
  previousBottom: number,
  fonts?: Fonts
): void {
  const lone = loneLine(previous);
  const was = lone?.leadingPt ?? 0;
  const { room, deficit } = shortfallOf(previous, current, previousBottom);
  const fits = deficit <= 0 || keepsPitch(previous, current, deficit);
  if (fits && !isCramped(lone)) return;
  if (setOnMultiple(current, previousBottom, fonts)) {
    // Nothing above it had to give after all.
    if (lone !== null) lone.leadingPt = was;
  } else if (!fits) current.leadingPt = Math.max(MIN_LEADING, room / BASELINE_SHARE);
}

/** The least of its pitch a paragraph of several lines may give up to the one below it. */
const MIN_YIELD = 0.93;

/**
 * A block quote ending a few points too close to the double-spaced paragraph
 * under it: tightening the lower paragraph takes those points off every one
 * of its lines, and the rest of the page rides up by the sum. Tightening the
 * upper one by a hair per line moves only its own lines, by less — so it
 * yields, when a hair is all it takes. True when it did.
 */
function yields(previous: TextParagraph, current: TextParagraph): boolean {
  const count = previous.lines.length;
  if (count < 2) return false;
  const currentTop = firstBaseline(current) + BASELINE_SHARE * current.leadingPt;
  const pitch = (firstBaseline(previous) - currentTop) / (count - BASELINE_SHARE);
  if (pitch >= previous.leadingPt || pitch < MIN_YIELD * previous.leadingPt) return false;
  previous.leadingPt = pitch;
  return true;
}
