/**
 * What the render test can take out of a page and put a question to: each
 * glyph of the page's own text, and each picture, reusable graphic or drawn
 * shape that lies wholly under something painted later.
 *
 * Left to the reading of the file (scrub-text-show.ts), because drawing the
 * page cannot say more about them:
 *   - text outside the visible page (it is not drawn at all);
 *   - invisible text (render mode 3): it paints nothing by definition, and
 *     whether it is a scan's text layer is a question about the picture;
 *   - clipping text (modes 4-7): it shapes what is painted after it;
 *   - text of 1pt or less: a speck that shows, yet nobody reads – it is removed as
 *     hidden text and its place is exempt from the picture comparison;
 *   - text and pictures inside a reusable graphic: the page holds only the
 *     graphic's name, so a piece of it cannot be taken out from here.
 */

import type { PdfRect } from '@shared/types';
import type { ShowOperation } from '../edit/text-runs';
import type { PageVerdicts, ShowVerdicts } from './scrub-text-classify';
import { coverage } from './scrub-text-cover';
import type { Faces } from './scrub-text-faces';
import { whollyOutside } from './scrub-text-geometry';
import type { Paint } from './scrub-text-paint';
import { drawnSize, isSpeck } from './scrub-text-run';
import { isDoubt } from './scrub-text-show';
import type { PixelBox } from './scrub-render-pixels';

/**
 * candidate  nothing of it showed so far; to be confirmed by taking it out
 * contested  something shows where it is, but other text shares the spot
 * seen       taking it out changes the page: a reader sees it
 * hidden     confirmed: the page is the same without it
 * open       could not be settled either way
 * blank      draws nothing and is meant to (a space): nothing to judge
 * slivers    seen, but only slivers of its ink show: nobody can read it
 */
export type AtomState =
  'candidate' | 'contested' | 'seen' | 'hidden' | 'open' | 'blank' | 'slivers';

export interface Atom {
  /** Its number in the ownership map: one per show, one per paint. */
  owner: number;
  /** Index in `verdicts.shows`, or -1 for a paint. */
  show: number;
  item: number;
  index: number;
  paint: Paint | null;
  /** Where it is on the page, user space. */
  areas: PdfRect[];
  /** The same on the screening picture; empty until the picture's size is known. */
  boxes: PixelBox[];
  meaning: 'text' | 'blank' | 'unknown';
  code: number;
  state: AtomState;
  /** Already tested by itself: a second failure is final. */
  alone: boolean;
  /** The reading of the file could not tell whether it shows: "seen" must then mean "can be read". */
  doubted: boolean;
}

/** A box this thin is a mark that sits on its neighbour (an accent, a joiner): never judged. */
const DEGENERATE = 0.1;

function testable(show: ShowOperation): boolean {
  const mode = ((show.renderMode % 4) + 4) % 4;
  return mode !== 3 && show.renderMode < 4 && !isSpeck(drawnSize(show));
}

function glyphAtoms(entry: ShowVerdicts, showIndex: number, faces: Faces): Atom[] {
  if (entry.layered || !testable(entry.show)) return [];
  return entry.show.items.flatMap((item, itemIndex) => {
    if (item.kind !== 'glyphs') return [];
    return item.glyphs.flatMap((glyph, index): Atom[] => {
      const verdict = entry.glyphs[itemIndex]?.[index] ?? 'visible';
      if (verdict === 'outside' || verdict === 'ocr') return [];
      if (glyph.box.width < DEGENERATE || glyph.box.height < DEGENERATE) return [];
      return [
        {
          owner: showIndex + 1,
          show: showIndex,
          item: itemIndex,
          index,
          paint: null,
          areas: [glyph.box],
          boxes: [],
          meaning: faces.meaning(entry.show.fontName, glyph.code),
          code: glyph.code,
          state: 'candidate',
          alone: false,
          doubted: isDoubt(verdict) && verdict !== 'piled-letters',
        },
      ];
    });
  });
}

/** Paints of one instruction: a shape drawn as several boxes is one thing to take out. */
function byInstruction(paints: readonly Paint[]): Paint[][] {
  const groups = new Map<number, Paint[]>();
  for (const paint of paints) groups.set(paint.start, [...(groups.get(paint.start) ?? []), paint]);
  return [...groups.values()];
}

/** Wholly under paint drawn later that may hide it, several boxes counting together. */
function underLaterPaint(group: readonly Paint[], all: readonly Paint[]): boolean {
  const last = Math.max(...group.map((paint) => paint.seq));
  const over = all
    .filter((paint) => paint.seq > last && paint.cover !== 'none' && !paint.unseen)
    .flatMap((paint) => (paint.box === null ? [] : [paint.box]));
  return group.every((paint) => paint.box !== null && coverage(paint.box, over).full);
}

/**
 * The paints worth a question: those the reading of the file already calls
 * unseen (to confirm), and those wholly under later paint. A drawing on bare
 * paper in the paper's own colour is not one of them: there is nothing under
 * anything, and nothing to find.
 */
function paintAtoms(verdicts: PageVerdicts, crop: PdfRect, firstOwner: number): Atom[] {
  const own = verdicts.paints.filter((paint) => paint.own && !paint.layered);
  const outside = new Set(verdicts.outsidePaints.map((paint) => paint.start));
  const groups = byInstruction(own).filter((group) => {
    const [first] = group;
    if (first === undefined || outside.has(first.start)) return false;
    if (group.some((paint) => paint.placed !== null && whollyOutside(paint.placed, crop))) {
      return false;
    }
    return group.some((paint) => paint.unseen) || underLaterPaint(group, verdicts.paints);
  });
  return groups.map((group, index) => ({
    owner: firstOwner + index,
    show: -1,
    item: -1,
    index: -1,
    paint: group[0] ?? null,
    areas: group.flatMap((paint) => (paint.box === null ? [] : [paint.box])),
    boxes: [],
    meaning: 'text',
    code: -1,
    state: 'candidate',
    alone: false,
    doubted: false,
  }));
}

/** Every glyph and paint of one page the render test can put a question to. */
export function atomsOf(verdicts: PageVerdicts, faces: Faces, crop: PdfRect): Atom[] {
  const glyphs = verdicts.shows.flatMap((entry, index) => glyphAtoms(entry, index, faces));
  return [...glyphs, ...paintAtoms(verdicts, crop, verdicts.shows.length + 1)];
}

/** Places where a change is expected and allowed: the specks of text of 1pt or less. */
export function speckAreas(verdicts: PageVerdicts): PdfRect[] {
  return verdicts.shows
    .filter(({ show }) => isSpeck(drawnSize(show)))
    .flatMap(({ show }) =>
      show.items.flatMap((item) =>
        item.kind === 'glyphs' ? item.glyphs.map((glyph) => glyph.box) : []
      )
    );
}
