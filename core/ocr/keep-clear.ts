/**
 * Areas of a page picture where no recognized word may be written: the bars of
 * a redaction. Recognition reads a picture in which that content is already
 * destroyed, so nothing should ever be found there – this is the second lock
 * on the same door.
 *
 * A word on or across an area is left out. A word that only grazes one is kept
 * and cut back to the edge: Tesseract draws its boxes a few pixels generously,
 * and on single-spaced lines a bar touches the words above and below it, which
 * nobody marked. Either way nothing that is written overlaps an area.
 */

import type { OcrWord, PixelBox } from './types';

/** A graze is at most this share of the word's own height. */
const GRAZE = 0.25;

function touches(left: PixelBox, right: PixelBox): boolean {
  return left.x0 < right.x1 && left.x1 > right.x0 && left.y0 < right.y1 && left.y1 > right.y0;
}

/** One side of the box moved to the area's edge, when that takes `most` pixels or fewer. */
function cutBack(box: PixelBox, area: PixelBox, most: number): PixelBox | null {
  const cuts: { by: number; left: PixelBox }[] = [
    { by: box.y1 - area.y0, left: { ...box, y1: area.y0 } },
    { by: area.y1 - box.y0, left: { ...box, y0: area.y1 } },
    { by: box.x1 - area.x0, left: { ...box, x1: area.x0 } },
    { by: area.x1 - box.x0, left: { ...box, x0: area.x1 } },
  ];
  const least = cuts.reduce((best, cut) => (cut.by < best.by ? cut : best));
  const isCollapsed = least.left.x1 <= least.left.x0 || least.left.y1 <= least.left.y0;
  return least.by > most || isCollapsed ? null : least.left;
}

/**
 * The box a word is DRAWN in: sitting on its line's baseline at the line's
 * type size when Tesseract reported them, else its own bounding box. A box
 * alone puts "dog" and "dot" on different baselines and sizes every word by
 * its own ascenders; the line's figures put a line of text on one baseline.
 */
export function placedBox(word: OcrWord): PixelBox {
  if (word.baselinePx === undefined) return word.box;
  const sizePx = word.sizePx ?? word.box.y1 - word.box.y0;
  // A bare number has no descenders: its box bottom IS its baseline, and it is
  // often a pleading line number Tesseract folded into the text line beside
  // it, whose baseline sits elsewhere.
  const baselinePx = /^\d+$/.test(word.text) ? word.box.y1 : word.baselinePx;
  return { x0: word.box.x0, x1: word.box.x1, y0: baselinePx - sizePx, y1: baselinePx };
}

/** The word drawn clear of the area too, or in its own box when its line's place will not do. */
function placedClearOf(word: OcrWord, area: PixelBox): OcrWord {
  const placed = placedBox(word);
  if (!touches(placed, area)) return word;
  const cut = cutBack(placed, area, (placed.y1 - placed.y0) / 2);
  if (cut !== null && cut.x0 === placed.x0 && cut.x1 === placed.x1) {
    return { ...word, baselinePx: cut.y1, sizePx: cut.y1 - cut.y0 };
  }
  return { text: word.text, box: word.box, confidence: word.confidence };
}

function clearOf(word: OcrWord, area: PixelBox): OcrWord | null {
  if (!touches(word.box, area)) return placedClearOf(word, area);
  const box = cutBack(word.box, area, (word.box.y1 - word.box.y0) * GRAZE);
  return box === null ? null : placedClearOf({ ...word, box }, area);
}

export function wordsClearOf(words: readonly OcrWord[], areas: readonly PixelBox[]): OcrWord[] {
  return words.flatMap((word) => {
    let kept: OcrWord | null = word;
    for (const area of areas) kept = kept === null ? null : clearOf(kept, area);
    return kept === null ? [] : [kept];
  });
}
