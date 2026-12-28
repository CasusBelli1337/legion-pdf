/**
 * The band of ink a thick stroked line lays down: a marker pen drawn through
 * a line of text hides it as surely as a filled box does.
 *
 * Only straight pieces that run level or upright under a transform that is
 * itself upright give a band this can be sure of: the piece's own length,
 * widened by half the pen on either side. Caps and joins only add ink beyond
 * that, so the band is never larger than what was painted. A slanted piece, a
 * curve, or a turned transform gives no band, and the caller falls back to
 * the box around the whole stroke, which may hide but is never certain to.
 *
 * A thin stroke is a rule, an underline or a border, and hides no text a
 * reader could otherwise read, so it gets no band at all. That also keeps a
 * page of fine line art from becoming thousands of covers to test each glyph
 * against.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import type { Matrix } from '../edit/matrix';
import { upright } from './scrub-text-geometry';
import { SAME, type PathShape } from './scrub-text-path';

/** A pen narrower than this, in points, draws rules and borders, not covers. */
export const THICK_PEN = 2;

export interface Pen {
  /** How wide the pen's mark is across a line that runs up the page, in points. */
  across: number;
  /** How tall it is across a line that runs level. */
  upward: number;
}

/**
 * The pen as it lands on the page. The line width is set in the path's own
 * space; an upright transform stretches it by one factor each way.
 */
export function penOf(ctm: Matrix, lineWidth: number): Pen {
  const [a, b, c, d] = ctm;
  return {
    across: lineWidth * (Math.abs(a) + Math.abs(c)),
    upward: lineWidth * (Math.abs(b) + Math.abs(d)),
  };
}

export function isThick(pen: Pen): boolean {
  return Math.max(pen.across, pen.upward) >= THICK_PEN;
}

function bandOf(from: PdfPoint, to: PdfPoint, pen: Pen): PdfRect | 'none' | 'slanted' {
  const [dx, dy] = [Math.abs(to.x - from.x), Math.abs(to.y - from.y)];
  if (dx < SAME && dy < SAME) return 'none';
  if (dy < SAME) {
    return { x: Math.min(from.x, to.x), y: from.y - pen.upward / 2, width: dx, height: pen.upward };
  }
  if (dx < SAME) {
    return { x: from.x - pen.across / 2, y: Math.min(from.y, to.y), width: pen.across, height: dy };
  }
  return 'slanted';
}

/**
 * One band per straight piece of the path, or null when any piece of it is
 * something this cannot be sure of.
 */
export function strokeBands(path: PathShape, ctm: Matrix, pen: Pen): PdfRect[] | null {
  if (!path.straight || !upright(ctm)) return null;
  const bands: PdfRect[] = [];
  for (const run of path.runs) {
    for (let index = 0; index + 1 < run.length; index += 1) {
      const [from, to] = [run[index], run[index + 1]];
      const band = from && to ? bandOf(from, to, pen) : 'none';
      if (band === 'slanted') return null;
      if (band !== 'none') bands.push(band);
    }
  }
  return bands;
}

/** The box around a whole stroke, pen included: everything it could have inked. */
export function strokeReach(bounds: PdfRect, pen: Pen): PdfRect {
  return {
    x: bounds.x - pen.across / 2,
    y: bounds.y - pen.upward / 2,
    width: bounds.width + pen.across,
    height: bounds.height + pen.upward,
  };
}
