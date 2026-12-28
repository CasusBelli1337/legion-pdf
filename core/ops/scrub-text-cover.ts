/**
 * Is a glyph under something drawn after it?
 *
 * Hidden needs proof: the glyph's whole box, with room to spare for ink that
 * overhangs it, lies under paint that is certain to hide (scrub-text-paint.ts
 * says what that takes). Several such boxes side by side count together, so
 * text cannot be kept by covering it with two half boxes instead of one.
 *
 * A glyph mostly under paint that only MAY hide it (a see-through picture, an
 * odd shape, a layer) is a doubt. A glyph with only a little paint across it
 * (an underline, a strike-through, a table rule) is plainly still readable
 * and is left alone without comment.
 */

import type { PdfRect } from '@shared/types';
import { contains, intersect, stripsBetween } from './scrub-text-geometry';
import type { Paint } from './scrub-text-paint';

/** Under this share of its box, paint across a glyph leaves it readable. */
const MOSTLY = 0.5;
/** A glyph crossed by more boxes than this is judged on the largest ones only. */
const MAX_BOXES = 32;
/** Glyphs overhang their box (italics, accents, tails): this much of the height, each side. */
const OVERHANG = 0.1;

/** The glyph's box with room for ink that overhangs it. */
export function roomFor(box: PdfRect): PdfRect {
  const margin = box.height * OVERHANG;
  return {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

/** A box by its edges, so cutting one against another never moves an edge by rounding. */
interface Span {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

function spanOf(box: PdfRect): Span {
  return { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
}

function within(span: Span, limit: Span): Span {
  return {
    left: Math.max(span.left, limit.left),
    bottom: Math.max(span.bottom, limit.bottom),
    right: Math.min(span.right, limit.right),
    top: Math.min(span.top, limit.top),
  };
}

function spanArea(span: Span): number {
  return Math.max(0, span.right - span.left) * Math.max(0, span.top - span.bottom);
}

/** Thinner than this, a strip between two edges is rounding, not page. */
const SLIVER = 1e-7;

/** A cell cut along every edge lies wholly inside or wholly outside each part: its middle tells. */
function holdsMiddle(part: Span, cell: Span): boolean {
  const [x, y] = [(cell.left + cell.right) / 2, (cell.bottom + cell.top) / 2];
  return x > part.left && x < part.right && y > part.bottom && y < part.top;
}

/**
 * How much of `box` the boxes cover between them, exactly: the box is cut
 * along every edge, and each piece is either wholly under one of them or not.
 */
export function coverage(box: PdfRect, over: readonly PdfRect[]): { full: boolean; share: number } {
  const whole = spanOf(box);
  const parts = over
    .map((rect) => within(spanOf(rect), whole))
    .filter((span) => spanArea(span) > 0)
    .sort((first, second) => spanArea(second) - spanArea(first))
    .slice(0, MAX_BOXES);
  if (parts.length === 0 || spanArea(whole) <= 0) return { full: false, share: 0 };
  const all = [whole, ...parts];
  const columns = stripsBetween(
    all.flatMap((span) => [span.left, span.right]),
    SLIVER
  );
  const rows = stripsBetween(
    all.flatMap((span) => [span.bottom, span.top]),
    SLIVER
  );
  const cells = columns.flatMap(([left, right]) =>
    rows.map(([bottom, top]) => ({ left, bottom, right, top }))
  );
  const under = cells.filter((cell) => parts.some((part) => holdsMiddle(part, cell)));
  const covered = under.reduce((total, cell) => total + spanArea(cell), 0);
  return {
    full: cells.length > 0 && under.length === cells.length,
    share: covered / spanArea(whole),
  };
}

function overlaps(first: PdfRect, second: PdfRect): boolean {
  const shared = intersect(first, second);
  return shared.width > 0 && shared.height > 0;
}

export type CoverVerdict = 'hidden' | 'see-through-cover' | 'partly-covered' | null;

/**
 * What paint drawn after the glyph does to it. `covers` is every paint that may
 * hide something, in drawing order, and those from `laterFrom` on were drawn
 * after the glyph; `room` is the glyph's box with overhang.
 */
export function coverVerdict(
  room: PdfRect,
  covers: readonly Paint[],
  laterFrom: number
): CoverVerdict {
  const across: Paint[] = [];
  for (let index = laterFrom; index < covers.length; index += 1) {
    const paint = covers[index];
    if (paint !== undefined && (paint.box === null || overlaps(paint.box, room))) {
      across.push(paint);
    }
  }
  if (across.length === 0) return null;
  // Paint with no box (a shading under no clip) may reach anywhere.
  const boxOf = (paint: Paint): PdfRect => paint.box ?? room;
  const certain = across.filter((paint) => paint.cover === 'certain').map(boxOf);
  if (coverage(room, certain).full) return 'hidden';
  if (coverage(room, across.map(boxOf)).share < MOSTLY) return null;
  const underPicture = across.some((paint) => paint.kind === 'image' && contains(paint.box, room));
  return underPicture ? 'see-through-cover' : 'partly-covered';
}
