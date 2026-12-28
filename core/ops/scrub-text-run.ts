/**
 * What holds for every glyph of one show instruction: how it was inked, and
 * the handful of facts that rule the whole run in or out before any glyph's
 * place on the page is looked at.
 */

import type { ShowOperation } from '../edit/text-runs';
import { toneOf, type Colour } from './scrub-text-ink';
import { INVISIBLE_ALPHA, type Paint, type TextInk } from './scrub-text-paint';

type Channel = 'fill' | 'stroke';

/** Which inks each render mode lays down (modes 4-7 add a clip and paint the same). */
const PAINTED: Record<number, readonly Channel[]> = {
  0: ['fill'],
  1: ['stroke'],
  2: ['fill', 'stroke'],
  3: [],
};

/** Text drawn at this size or smaller, in points, is not readable by anyone. */
const SPECK_SIZE = 1;

/** Rounding slack: 1 pt text comes out of the transforms as 1.0000000002 as often as 1. */
const SIZE_SLACK = 1e-3;

/** Text of 1pt or less: it leaves a speck on the page that nobody reads. */
export function isSpeck(size: number): boolean {
  return size <= SPECK_SIZE + SIZE_SLACK;
}

export interface RunFacts {
  ink: TextInk | undefined;
  /** Clipping text that later paint shows through: never hidden, never removed. */
  keep: boolean;
  invisible: boolean;
  /** Fully transparent, or drawn at 1pt or smaller. */
  faint: boolean;
  /** The drawn size of one em, in points. */
  size: number;
  /** Every colour the glyphs are painted in. */
  inks: readonly Colour[];
  /** A colour or effect that cannot be read: whether it shows is not known. */
  unknownInk: boolean;
  /** Where, in the page's list of paint that may hide something, paint drawn after the run starts. */
  laterFrom: number;
}

/** The first paint drawn after `seq`; the list is in drawing order. */
function firstAfter(covers: readonly Paint[], seq: number): number {
  let low = 0;
  let high = covers.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((covers[middle]?.seq ?? 0) > seq) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The drawn height and width of one em: the size a reader actually sees. */
export function drawnSize(show: ShowOperation): number {
  const [a, b, c, d] = show.matrix;
  const height = Math.abs(show.size) * Math.hypot(c, d);
  const width = Math.abs(show.size * show.before.horizontal) * Math.hypot(a, b);
  return Math.min(height, width);
}

/**
 * The paint walk and the text walk read the same bytes with the same lexer, so
 * they must agree on the transform and render mode at every show. When they do
 * not, something (usually picture data inside the stream) threw the text walk
 * off, and nothing it placed on this page can be trusted.
 */
function agrees(show: ShowOperation, ink: TextInk): boolean {
  return (
    ink.renderMode === show.renderMode &&
    ink.ctm.every((value, index) => Math.abs(value - (show.before.ctm[index] ?? 0)) < 1e-6)
  );
}

export function runFacts(
  show: ShowOperation,
  found: TextInk | undefined,
  covers: readonly Paint[]
): RunFacts {
  const channels = PAINTED[((show.renderMode % 4) + 4) % 4] ?? [];
  const invisible = channels.length === 0;
  const size = drawnSize(show);
  const tiny = isSpeck(size);
  if (found === undefined || !agrees(show, found)) {
    const unread = { keep: false, inks: [], unknownInk: true, laterFrom: covers.length };
    return { ink: undefined, invisible, faint: tiny, size, ...unread };
  }
  const ink = found;
  const transparent = channels.every(
    (channel) => (channel === 'fill' ? ink.fillAlpha : ink.strokeAlpha) <= INVISIBLE_ALPHA
  );
  const inks = channels.map((channel) => (channel === 'fill' ? ink.fill : ink.stroke));
  return {
    ink,
    keep: show.renderMode >= 4 && ink.clipsLaterPaint,
    invisible,
    faint: transparent || tiny,
    size,
    inks,
    unknownInk: ink.effects || inks.some((colour) => toneOf(colour) === 'unknown'),
    laterFrom: firstAfter(covers, ink.seq),
  };
}
