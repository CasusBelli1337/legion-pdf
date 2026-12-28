/**
 * A whole page judged for text nobody can see: every glyph's verdict
 * (scrub-text-show.ts decides each), the pictures no reader shows, and what
 * could not be judged.
 *
 * The page's own text and the text inside its reusable graphics are judged in
 * one pass, in drawing order, so each sees exactly what was painted before and
 * after it. Text in a graphic is judged the same way but can never be removed
 * from here: anything about it that is not plainly visible becomes a doubt.
 */

import type { PdfRect } from '@shared/types';
import type { ShowOperation } from '../edit/text-runs';
import { withBuriedPictures } from './scrub-text-buried';
import type { Faces } from './scrub-text-faces';
import { whollyOutside } from './scrub-text-geometry';
import { doubtPiledLetters, doubtUnderLetters, type Judged } from './scrub-text-over';
import type { Paint, PaintWalk } from './scrub-text-paint';
import { runFacts } from './scrub-text-run';
import {
  classifyShow,
  isDoubt,
  remember,
  unknownFont,
  type Context,
  type Doubt,
  type Entry,
  type Verdict,
} from './scrub-text-show';
import type { Ground } from './scrub-text-under';

export type { Doubt, Verdict } from './scrub-text-show';

export interface ShowVerdicts {
  show: ShowOperation;
  /** One list per item of the show; a kerning adjustment gets an empty list. */
  glyphs: Verdict[][];
  /** Inside a layer switched off when the file opens (false unless layers were read). */
  layerOff: boolean;
  /** Inside any layer, on or off: the render test leaves such text to the layer check. */
  layered: boolean;
}

export interface PageVerdicts {
  shows: ShowVerdicts[];
  /** Text inside reusable graphics, judged like the page's own; it cannot be removed here. */
  formShows: ShowVerdicts[];
  /** Pictures and forms the page's own stream places wholly outside the visible page. */
  outsidePaints: Paint[];
  /** Pictures on the visible page that no reader shows, placed by the page's own stream. */
  unseenPaints: Paint[];
  doubts: Set<Doubt>;
  /** Everything the page paints besides text, in drawing order: what the render test picks from. */
  paints: Paint[];
  /** Where pictures in doubt lie (the reading calls them unseen, the drawing shows them): to point at. */
  paintDoubts: PdfRect[];
  /**
   * Of the shows with hidden glyphs, those hidden only because drawing found
   * their near-background ink unseeable. Set when a drawing's finding is laid
   * over the reading; the reading alone never calls such text hidden.
   */
  faintRuns?: number;
}

export interface PageInput {
  shows: readonly ShowOperation[];
  walk: PaintWalk;
  /** The visible page: the crop box, within the media box. */
  crop: PdfRect;
  fonts: ReadonlySet<string>;
  /** What the page's own fonts say about their glyphs. */
  faces: Faces;
  /** Some face on the page fell back to nominal widths. */
  approximate: boolean;
}

function groundOf(paint: Paint): Ground {
  return {
    seq: paint.seq,
    box: paint.box,
    colours: paint.colours,
    solid: paint.cover === 'certain',
    maybe: paint.cover === 'possible',
    formAt: paint.kind === 'form' ? paint.start : null,
  };
}

function contextFor(walk: PaintWalk, crop: PdfRect): Context {
  // A picture nobody sees hides nothing and backs nothing: no verdict may lean on it.
  const seen = walk.paints.filter((paint) => !paint.unseen);
  const all = seen.map(groundOf);
  return {
    crop,
    images: seen.filter((paint) => paint.kind === 'image'),
    covers: seen.filter((paint) => paint.cover !== 'none'),
    grounds: {
      solids: all.filter((ground) => ground.solid),
      maybes: all.filter((ground) => ground.maybe),
      all,
    },
  };
}

/** Every show on the page and in its reusable graphics, in the order it was drawn. */
function entriesOf(page: PageInput): Entry[] {
  const own = page.shows.map((show) => ({
    show,
    ink: page.walk.inks.get(show.end),
    formAt: null,
    fonts: page.fonts,
    faces: page.faces,
    approximate: page.approximate,
  }));
  const inForms = page.walk.formTexts.flatMap((form) =>
    form.scan.shows.map((show) => ({
      show,
      ink: form.inks.get(show.end),
      formAt: form.start,
      fonts: form.fonts,
      faces: form.faces,
      approximate: form.scan.approximate,
    }))
  );
  const order = (entry: Entry): number => entry.ink?.seq ?? Number.POSITIVE_INFINITY;
  return [...own, ...inForms].sort((first, second) => order(first) - order(second));
}

function onPage(paint: Paint, crop: PdfRect): boolean {
  return paint.placed === null || !whollyOutside(paint.placed, crop);
}

/** A picture nobody sees inside a form cannot be deleted here: the page holds only the `Do`. */
function strandedPicture(walk: PaintWalk, gone: ReadonlySet<number>, crop: PdfRect): boolean {
  return walk.paints.some(
    (paint) =>
      paint.kind === 'image' &&
      !paint.removable &&
      !gone.has(paint.start) &&
      (paint.unseen || !onPage(paint, crop))
  );
}

/** What one judged show leaves open. */
function doubtsOf(entry: Entry, glyphs: Verdict[][], gone: ReadonlySet<number>): Doubt[] {
  const found = glyphs.flat();
  if (entry.formAt === null) {
    return [...(unknownFont(entry) ? (['unreadable'] as const) : []), ...found.filter(isDoubt)];
  }
  // Text inside a form cannot be rewritten here: anything not plainly visible is a doubt,
  // unless the whole form is off the page and goes with its `Do`.
  const open = unknownFont(entry) || found.some((verdict) => verdict !== 'visible');
  return open && !gone.has(entry.formAt) ? ['in-form'] : [];
}

/** Every glyph's verdict on one page, the pictures nobody sees, and what could not be judged. */
export function classifyPage(page: PageInput): PageVerdicts {
  const { crop } = page;
  const walk = { ...page.walk, paints: withBuriedPictures(page.walk.paints) };
  const context = contextFor(walk, crop);
  const outsidePaints = walk.paints.filter((paint) => paint.removable && !onPage(paint, crop));
  const unseenPaints = walk.paints.filter(
    (paint) => paint.removable && paint.unseen && onPage(paint, crop)
  );
  const gone = new Set(outsidePaints.map((paint) => paint.start));
  const doubts = new Set<Doubt>(walk.unreadable ? ['unreadable'] : []);
  const verdicts: PageVerdicts = {
    shows: [],
    formShows: [],
    outsidePaints,
    unseenPaints,
    doubts,
    paints: walk.paints,
    paintDoubts: [],
  };
  const all = entriesOf(page).map((entry): Judged => {
    const run = runFacts(entry.show, entry.ink, context.covers);
    const glyphs = classifyShow(entry, run, context);
    remember(context, entry, run, glyphs);
    return { entry, run, glyphs };
  });
  // These two turn on the text around a glyph, so they wait until all of it is judged.
  doubtUnderLetters(all);
  doubtPiledLetters(all);
  for (const { entry, glyphs } of all) {
    const judged = {
      show: entry.show,
      glyphs,
      layerOff: entry.ink?.layerOff === true,
      layered: entry.ink?.layered === true,
    };
    if (entry.formAt === null) verdicts.shows.push(judged);
    else verdicts.formShows.push(judged);
    for (const doubt of doubtsOf(entry, glyphs, gone)) doubts.add(doubt);
  }
  if (strandedPicture(walk, gone, crop)) doubts.add('in-form');
  return verdicts;
}

/** How many glyphs carry each verdict: what a removal must leave unchanged outside its choice. */
export function tally(verdicts: PageVerdicts): Map<Verdict, number> {
  const counts = new Map<Verdict, number>();
  for (const found of verdicts.shows.flatMap((entry) => entry.glyphs.flat())) {
    // "Piled" is said of visible text by its neighbours, which a removal may take away.
    const verdict = found === 'piled-letters' ? 'visible' : found;
    counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
  }
  return counts;
}

/** Show operations with at least one glyph of this verdict: the unit every count here uses. */
export function runsWith(verdicts: PageVerdicts, target: Verdict): number {
  return verdicts.shows.filter((entry) => entry.glyphs.some((list) => list.includes(target)))
    .length;
}
