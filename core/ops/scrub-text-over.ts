/**
 * Two things about text that only show once the whole page has been judged,
 * because they turn on the OTHER text around a glyph. Neither can be proved
 * from the numbers alone, so both are doubts: named by page, never removed.
 *
 * UNDER LARGER LETTERS. A row of solid squares from a symbol font set over a
 * line hides it as well as a box does, but whether a glyph is a solid square
 * is in the font's outlines, not in the page. So text that lies wholly under
 * the boxes of clearly larger, opaque, upright glyphs drawn after it is
 * reported. Text of about the same size drawn over text is everyday (a bold
 * made by striking twice, an accent set over its letter) and is left alone.
 *
 * LETTERS PILED ON ONE SPOT. Spacing can pull every letter of a word back
 * onto the one before it: a blot on the page, a word to anything that reads
 * the file. A run is piled only when several letters in a row each start
 * within a fraction of their own width of the last, which no kerning, no
 * condensed face and no tracking comes near. The same letter struck twice in
 * place (another way to make a bold) does not count.
 */

import type { PdfRect } from '@shared/types';
import type { ShownGlyph } from '../edit/text-runs';
import { coverage, roomFor } from './scrub-text-cover';
import { intersect, upright } from './scrub-text-geometry';
import type { RunFacts } from './scrub-text-run';
import type { Entry, Verdict } from './scrub-text-show';

/** One show with its verdicts, which the checks here may turn into doubts. */
export interface Judged {
  entry: Entry;
  run: RunFacts;
  glyphs: Verdict[][];
}

interface Letter {
  seq: number;
  size: number;
  box: PdfRect;
  code: number;
  entry: Entry;
}

/**
 * A glyph must be this many times the size of the text under it to count as
 * covering it. A glyph's box only holds another glyph's box, overhang and
 * all, from about this size up, so this is what "wholly under" already asks;
 * saying it first spares testing every letter against every later one.
 */
const CLEARLY_LARGER = 1.2;
/** A letter starting closer to the last than this share of its width sits on top of it. */
const ON_TOP = 0.25;
/** Fewer letters than this on one spot is an accent or a ligature, not a pile. */
const PILE = 4;

function eachGlyph(
  judged: Judged,
  visit: (glyph: ShownGlyph, verdict: Verdict, set: (verdict: Verdict) => void) => void
): void {
  judged.entry.show.items.forEach((item, index) => {
    if (item.kind !== 'glyphs') return;
    item.glyphs.forEach((glyph, at) => {
      const list = judged.glyphs[index];
      if (list === undefined) return;
      visit(glyph, list[at] ?? 'visible', (verdict) => {
        list[at] = verdict;
      });
    });
  });
}

/** Glyphs that could hide what is under them: visible, opaque, upright, in a color that is read. */
function lettersOf(all: readonly Judged[]): Letter[] {
  const letters: Letter[] = [];
  for (const judged of all) {
    const { ink } = judged.run;
    const solid = ink !== undefined && ink.fillAlpha >= 1 && ink.strokeAlpha >= 1;
    if (!solid || judged.run.unknownInk || !upright(judged.entry.show.matrix)) continue;
    eachGlyph(judged, (glyph, verdict) => {
      if (verdict !== 'visible') return;
      const { box, code } = glyph;
      letters.push({ seq: ink.seq, size: judged.run.size, box, code, entry: judged.entry });
    });
  }
  return letters;
}

function overlaps(first: PdfRect, second: PdfRect): boolean {
  const shared = intersect(first, second);
  return shared.width > 0 && shared.height > 0;
}

function isBlank(letter: Letter): boolean {
  return letter.entry.faces.blank(letter.entry.show.fontName, letter.code);
}

/** Visible glyphs wholly under clearly larger glyphs drawn later become a doubt. */
export function doubtUnderLetters(all: readonly Judged[]): void {
  const letters = lettersOf(all);
  // The largest letter from each place in the drawing order on: most text has none larger after it.
  const largestFrom = new Array<number>(letters.length + 1).fill(0);
  for (let index = letters.length - 1; index >= 0; index -= 1) {
    largestFrom[index] = Math.max(largestFrom[index + 1] ?? 0, letters[index]?.size ?? 0);
  }
  for (const judged of all) {
    const { ink, size } = judged.run;
    if (ink === undefined) continue;
    const from = letters.findIndex((letter) => letter.seq > ink.seq);
    if (from < 0 || (largestFrom[from] ?? 0) < size * CLEARLY_LARGER) continue;
    const larger = letters.slice(from).filter((letter) => letter.size >= size * CLEARLY_LARGER);
    eachGlyph(judged, (glyph, verdict, set) => {
      if (verdict !== 'visible') return;
      const room = roomFor(glyph.box);
      const over = larger.filter((letter) => overlaps(letter.box, room) && !isBlank(letter));
      const boxes = over.map((letter) => letter.box);
      if (!coverage(room, boxes).full) return;
      // A space under large letters has nothing to hide.
      if (!judged.entry.faces.blank(judged.entry.show.fontName, glyph.code)) set('under-glyphs');
    });
  }
}

/** How far the pen moved between two glyphs, against the width of the first. */
function sitsOnTop(first: ShownGlyph, second: ShownGlyph, level: boolean): boolean {
  const width = level ? first.box.width : first.box.height;
  const step = Math.hypot(second.origin.x - first.origin.x, second.origin.y - first.origin.y);
  return first.code !== second.code && width > 0.5 && step < width * ON_TOP;
}

function isPiled(judged: Judged): boolean {
  const { show } = judged.entry;
  if (!upright(show.matrix)) return false;
  const level = Math.abs(show.matrix[0]) >= Math.abs(show.matrix[1]);
  const glyphs = show.items.flatMap((item) => (item.kind === 'glyphs' ? item.glyphs : []));
  let stacked = 0;
  for (let index = 0; index + 1 < glyphs.length; index += 1) {
    const [first, second] = [glyphs[index], glyphs[index + 1]];
    if (first && second && sitsOnTop(first, second, level)) stacked += 1;
  }
  return stacked >= PILE && stacked * 2 >= glyphs.length - 1;
}

/** Visible glyphs of a run whose letters are piled on one spot become a doubt. */
export function doubtPiledLetters(all: readonly Judged[]): void {
  for (const judged of all) {
    if (!isPiled(judged)) continue;
    eachGlyph(judged, (_glyph, verdict, set) => {
      if (verdict === 'visible') set('piled-letters');
    });
  }
}
