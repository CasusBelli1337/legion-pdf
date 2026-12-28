/**
 * Does a glyph's ink show against what was painted beneath it?
 *
 * White text on bare paper does not. Neither does yellow text on a page that
 * was first filled yellow. The ground a glyph stands on is the last thing
 * drawn before it that is certain to hide everything under the glyph's whole
 * box (scrub-text-paint.ts, `Cover`), or the paper when there is none.
 * Anything drawn on top of that ground and touching the glyph is "nearby".
 *
 * Text is hidden only when its ink is the SAME as the ground (scrub-text-ink.ts
 * says how strict that is) and as everything nearby. One thing of another
 * colour under or beside it and the text is visible: it wins every tie. When
 * the ground or something nearby cannot be read (a picture, a pattern, an
 * effect), the answer is a doubt, except that dark or coloured text standing
 * on a picture is simply text on a picture, which a reader sees.
 */

import type { PdfRect } from '@shared/types';
import { contains, touches } from './scrub-text-geometry';
import { PAPER, matchAll, toneOf, type Colour, type Match } from './scrub-text-ink';

/** Something drawn that text may stand on: a shape, a picture, a form, or earlier text. */
export interface Ground {
  seq: number;
  box: PdfRect | null;
  colours: readonly Colour[];
  /** Certain to hide whatever is under its box. */
  solid: boolean;
  /** May hide what is under its box, but is not certain to (an odd shape, a mask, a layer). */
  maybe: boolean;
  /** For a reusable graphic's own frame: the `Do` that drew it. */
  formAt: number | null;
}

export interface Grounds {
  /** Every ground certain to hide what is under it. */
  solids: readonly Ground[];
  /** Every ground that may hide what is under it. */
  maybes: readonly Ground[];
  /** Every ground, those included; visible glyphs join as they are judged. */
  all: Ground[];
}

export type GroundVerdict =
  'visible' | 'hidden' | 'white-over-picture' | 'matches-background' | 'unknown-ink' | 'too-faint';

export interface Standing {
  /** The glyph's box with room for overhang. */
  room: PdfRect;
  /** Every colour the glyph is painted in. */
  inks: readonly Colour[];
  seq: number;
  /** The `Do` of the reusable graphic the text is in, or null for the page's own text. */
  formAt: number | null;
}

function groundUnder(standing: Standing, solids: readonly Ground[]): Ground | null {
  let found: Ground | null = null;
  for (const ground of solids) {
    if (ground.seq >= standing.seq || !contains(ground.box, standing.room)) continue;
    if (found === null || ground.seq > found.seq) found = ground;
  }
  return found;
}

/**
 * A form's own frame says nothing about text inside that form: what the form
 * paints is on the list piece by piece.
 */
function isNearby(ground: Ground, standing: Standing, after: number): boolean {
  if (ground.seq <= after || ground.seq >= standing.seq) return false;
  if (ground.formAt !== null && ground.formAt === standing.formAt) return false;
  return touches(ground.box, standing.room);
}

/**
 * Ink that differs from its ground shows, unless the glyph also sits wholly
 * inside a later shape of its own colour that may or may not be solid there
 * (yellow text inside a yellow shape that is not a plain box).
 */
function onShapeOfItsColour(standing: Standing, maybes: readonly Ground[], after: number): boolean {
  return maybes.some(
    (ground) =>
      ground.seq > after &&
      ground.seq < standing.seq &&
      contains(ground.box, standing.room) &&
      matchAll(standing.inks, ground.colours) === 'same'
  );
}

/** Ink that does not differ from its ground: hidden unless something nearby says otherwise. */
function blendedVerdict(onBase: Match, onNearby: Match, white: boolean): GroundVerdict {
  if (onNearby === 'different') return 'visible';
  const answers = [onBase, onNearby];
  if (answers.includes('unknown')) return white ? 'white-over-picture' : 'matches-background';
  if (answers.includes('close')) return 'unknown-ink';
  return answers.includes('faint') ? 'too-faint' : 'hidden';
}

export function groundVerdict(standing: Standing, grounds: Grounds): GroundVerdict {
  const base = groundUnder(standing, grounds.solids);
  const after = base?.seq ?? -1;
  const onBase = matchAll(standing.inks, base?.colours ?? [PAPER]);
  if (onBase === 'different') {
    return onShapeOfItsColour(standing, grounds.maybes, after) ? 'matches-background' : 'visible';
  }
  const white = standing.inks.every((ink) => toneOf(ink) === 'white');
  // Dark or coloured text standing on a picture: a reader sees it.
  if (onBase === 'unknown' && !white) return 'visible';
  const nearby = grounds.all.filter((ground) => isNearby(ground, standing, after));
  const colours = nearby.flatMap((ground) => ground.colours);
  return blendedVerdict(onBase, matchAll(standing.inks, colours), white);
}

/** Whether any ground could make this ink invisible: the quick way out for ordinary dark text. */
export function mayBlend(inks: readonly Colour[], seq: number, grounds: Grounds): boolean {
  if (matchAll(inks, [PAPER]) !== 'different') return true;
  return [...grounds.solids, ...grounds.maybes].some(
    (ground) => ground.seq < seq && matchAll(inks, ground.colours) !== 'different'
  );
}
