/**
 * What could not be checked, as passages a person would recognise.
 *
 * The verdicts are per glyph and per drawing instruction, and a paragraph is
 * often dozens of instructions: "could not check 56 passages" on seven pages
 * was the count of instructions, which nobody can act on. Here the doubted
 * glyphs of one kind are gathered instruction by instruction, and pieces that
 * sit on one line or on lines stacked together are merged into one box: a
 * line or a block, with a place on the page to show.
 */

import type { PdfRect } from '@shared/types';
import type { Doubt, PageVerdicts, ShowVerdicts, Verdict } from './scrub-text-classify';
import { isDoubt } from './scrub-text-show';

function around(boxes: readonly PdfRect[]): PdfRect {
  const left = Math.min(...boxes.map((box) => box.x));
  const bottom = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const top = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: bottom, width: right - left, height: top - bottom };
}

/** The doubt a glyph is listed under, or null when it is not in doubt. */
type Listing = (verdict: Verdict) => Doubt | null;

const ownText: Listing = (verdict) => (isDoubt(verdict) ? verdict : null);
/** Text in a reusable graphic cannot be taken out from the page: whatever is not plainly visible is listed. */
const inGraphic: Listing = (verdict) => (verdict === 'visible' ? null : 'in-form');

/** One box per doubt for one instruction: the glyphs of it that carry that doubt. */
function piecesOf(entry: ShowVerdicts, listing: Listing, into: Map<Doubt, PdfRect[]>): void {
  const found = new Map<Doubt, PdfRect[]>();
  entry.show.items.forEach((item, index) => {
    if (item.kind !== 'glyphs') return;
    item.glyphs.forEach((glyph, at) => {
      const doubt = listing(entry.glyphs[index]?.[at] ?? 'visible');
      if (doubt !== null) found.set(doubt, [...(found.get(doubt) ?? []), glyph.box]);
    });
  });
  for (const [doubt, boxes] of found) into.set(doubt, [...(into.get(doubt) ?? []), around(boxes)]);
}

/** Close enough to be the same line or the next one: within half the shorter box's height. */
function neighbours(first: PdfRect, second: PdfRect): boolean {
  const reach = Math.max(1, Math.min(first.height, second.height) / 2);
  return (
    first.x - reach <= second.x + second.width &&
    second.x - reach <= first.x + first.width &&
    first.y - reach <= second.y + second.height &&
    second.y - reach <= first.y + first.height
  );
}

/** Boxes merged while any two are neighbours. */
export function mergeNeighbours(boxes: readonly PdfRect[]): PdfRect[] {
  let groups = boxes.map((box) => box);
  let merged = true;
  while (merged) {
    merged = false;
    const next: PdfRect[] = [];
    for (const box of groups) {
      const at = next.findIndex((other) => neighbours(other, box));
      if (at < 0) next.push(box);
      else {
        next[at] = around([next[at] ?? box, box]);
        merged = true;
      }
    }
    groups = next;
  }
  return groups;
}

/** The doubted passages of one page, by doubt: each a box on the page, user space. */
export function passagesOf(verdicts: PageVerdicts): Map<Doubt, PdfRect[]> {
  const pieces = new Map<Doubt, PdfRect[]>();
  for (const entry of verdicts.shows) piecesOf(entry, ownText, pieces);
  for (const entry of verdicts.formShows) piecesOf(entry, inGraphic, pieces);
  if (verdicts.paintDoubts.length > 0) {
    const known = pieces.get('shows-when-drawn') ?? [];
    pieces.set('shows-when-drawn', [...known, ...verdicts.paintDoubts]);
  }
  return new Map([...pieces].map(([doubt, boxes]) => [doubt, mergeNeighbours(boxes)]));
}
