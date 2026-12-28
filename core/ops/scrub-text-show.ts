/**
 * Deciding, glyph by glyph, whether anyone can see one show instruction's text.
 *
 * The order of the checks is the order a reader's eye would rule text out:
 * off the visible page; clipped away entirely; invisible by its render mode
 * (and then whether it is the text-recognition layer over a picture); fully
 * transparent or 1pt or less; hidden under a picture or a filled box drawn
 * later; and finally its colour against what was painted beneath it. Anything
 * that cannot be decided honestly becomes a doubt, which the caller reports by
 * page and never removes.
 *
 * "Never touch visible text" wins every tie: a cover must be known opaque and
 * must hold the whole glyph before the glyph counts as covered, a clip must
 * shut the whole glyph out, and text with anything of another colour under it
 * is visible.
 */

import type { PdfRect } from '@shared/types';
import type { ShowOperation, ShownGlyph } from '../edit/text-runs';
import { clippedAway, showsMiddle } from './scrub-text-clip';
import { coverVerdict, roomFor } from './scrub-text-cover';
import type { Faces } from './scrub-text-faces';
import { centredIn, whollyOutside } from './scrub-text-geometry';
import { UNREADABLE } from './scrub-text-ink';
import type { Paint, TextInk } from './scrub-text-paint';
import type { RunFacts } from './scrub-text-run';
import { groundVerdict, mayBlend, type Grounds } from './scrub-text-under';

/** Why something on a page could not be judged; each becomes one plain-English line. */
export type Doubt =
  | 'white-over-picture'
  | 'matches-background'
  | 'see-through-cover'
  | 'partly-covered'
  | 'clip-unknown'
  | 'under-glyphs'
  | 'piled-letters'
  | 'unknown-ink'
  /** Nearly the colour of what is under it, by the file's numbers: only drawing can say if it shows. */
  | 'too-faint'
  /** The same text once drawing showed it does show, faintly. */
  | 'faint-shows'
  | 'shows-when-drawn'
  | 'barely-shows'
  | 'render-unsure'
  | 'in-form'
  | 'unreadable';

export type Verdict = 'visible' | 'hidden' | 'outside' | 'ocr' | Doubt;

const SETTLED: ReadonlySet<Verdict> = new Set<Verdict>(['visible', 'hidden', 'outside', 'ocr']);

export function isDoubt(verdict: Verdict): verdict is Doubt {
  return !SETTLED.has(verdict);
}

/** What a page has painted, as the checks need it. */
export interface Context {
  crop: PdfRect;
  /** Pictures a reader sees: what invisible text must sit on to be a text-recognition layer. */
  images: readonly Paint[];
  /** Paint that may hide what is under it, in drawing order. */
  covers: readonly Paint[];
  /** Everything text may stand on. */
  grounds: Grounds;
}

/** One show instruction with where it came from. */
export interface Entry {
  show: ShowOperation;
  ink: TextInk | undefined;
  /** The `Do` of the reusable graphic it is in, or null for the page's own text. */
  formAt: number | null;
  fonts: ReadonlySet<string>;
  faces: Faces;
  /** Some face fell back to nominal widths: where its glyphs really are is not known. */
  approximate: boolean;
}

/** What the way the run was inked settles by itself, whatever lies around the glyph. */
function inkVerdict(glyph: ShownGlyph, run: RunFacts, context: Context): Verdict | null {
  if (run.keep) return 'visible';
  if (run.invisible) {
    return context.images.some((image) => centredIn(image.box, glyph.box)) ? 'ocr' : 'hidden';
  }
  return run.faint ? 'hidden' : null;
}

/**
 * 'ask' is a glyph only its colour against the page can settle. `sure` is
 * false when the glyph's place is a guess: then "clipped away" and "covered"
 * are doubts, never grounds for removing it.
 */
function glyphVerdict(
  glyph: ShownGlyph,
  run: RunFacts,
  context: Context,
  sure: boolean
): Verdict | 'ask' {
  if (whollyOutside(glyph.box, context.crop)) return 'outside';
  if (run.ink === undefined) return 'unreadable';
  const room = roomFor(glyph.box);
  if (clippedAway(room, run.ink.clip)) return sure ? 'hidden' : 'clip-unknown';
  const inked = inkVerdict(glyph, run, context);
  if (inked !== null) return inked;
  const covered = coverVerdict(room, context.covers, run.laterFrom);
  if (covered === 'hidden' && !sure) return 'partly-covered';
  return covered ?? (run.unknownInk ? 'unknown-ink' : 'ask');
}

/**
 * One answer for every glyph of the show that its colour must settle: a single
 * glyph that shows keeps them all, the way a reader sees a word, not letters.
 */
function colourVerdict(
  boxes: readonly PdfRect[],
  run: RunFacts,
  entry: Entry,
  context: Context
): Verdict {
  const seq = run.ink?.seq ?? 0;
  if (boxes.length === 0 || !mayBlend(run.inks, seq, context.grounds)) return 'visible';
  const found = boxes.map((box) =>
    groundVerdict(
      { room: roomFor(box), inks: run.inks, seq, formAt: entry.formAt },
      context.grounds
    )
  );
  if (found.includes('visible')) return 'visible';
  const doubt = found.find((verdict) => verdict !== 'hidden');
  if (doubt !== undefined) return doubt;
  // Matching the background proves nothing for glyphs that may paint in colours of their own.
  return entry.faces.ownColours(entry.show.fontName) ? 'unknown-ink' : 'hidden';
}

/**
 * The last word on one glyph. Text that would show, under a clip that cuts its
 * middle away or cannot be followed, is a doubt. A doubt about a blank glyph
 * is dropped: a space has nothing to show. A glyph that is not a space and
 * that its font draws as nothing is hidden.
 */
function settle(glyph: ShownGlyph, verdict: Verdict, run: RunFacts, entry: Entry): Verdict {
  const cut =
    verdict === 'visible' && run.ink !== undefined && !showsMiddle(glyph.box, run.ink.clip);
  const judged = cut ? 'clip-unknown' : verdict;
  const open = isDoubt(judged) && judged !== 'unreadable';
  const { faces, show } = entry;
  // Whatever else is true of it, a glyph its font draws as nothing is text nobody sees.
  if ((open || judged === 'visible') && faces.drawsNothing(show.fontName, glyph.code)) {
    return 'hidden';
  }
  return open && faces.blank(show.fontName, glyph.code) ? 'visible' : judged;
}

/** Every glyph's verdict for one show: one list per item, empty for a kerning adjustment. */
export function classifyShow(entry: Entry, run: RunFacts, context: Context): Verdict[][] {
  const first = entry.show.items.map((item) =>
    item.kind === 'glyphs'
      ? item.glyphs.map((glyph) => glyphVerdict(glyph, run, context, !entry.approximate))
      : []
  );
  const asked = entry.show.items.flatMap((item, index) =>
    item.kind === 'glyphs'
      ? item.glyphs.filter((_glyph, at) => first[index]?.[at] === 'ask').map((glyph) => glyph.box)
      : []
  );
  const colour = colourVerdict(asked, run, entry, context);
  return entry.show.items.map((item, index) =>
    item.kind === 'glyphs'
      ? item.glyphs.map((glyph, at) => {
          const verdict = first[index]?.[at] ?? 'unreadable';
          return settle(glyph, verdict === 'ask' ? colour : verdict, run, entry);
        })
      : []
  );
}

/** Text whose face is not in the resources cannot be placed, so it cannot be judged. */
export function unknownFont(entry: Entry): boolean {
  return (
    !entry.fonts.has(entry.show.fontName) && entry.show.items.some((item) => item.kind === 'glyphs')
  );
}

/** Visible glyphs become something later text may stand on. */
export function remember(context: Context, entry: Entry, run: RunFacts, glyphs: Verdict[][]): void {
  if (run.ink === undefined) return;
  const { seq } = run.ink;
  // Clipping text shows whatever is painted through it: no colour of its own to read.
  const colours = run.keep ? [UNREADABLE] : run.inks;
  entry.show.items.forEach((item, index) => {
    if (item.kind !== 'glyphs') return;
    item.glyphs.forEach((glyph, at) => {
      if (glyphs[index]?.[at] !== 'visible') return;
      const ground = { seq, box: glyph.box, colours, solid: false, maybe: false, formAt: null };
      context.grounds.all.push(ground);
    });
  });
}
