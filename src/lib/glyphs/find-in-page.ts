/**
 * Finding a term on one page and saying exactly where each hit is drawn.
 * Matching is done on folded text (page-search-text.ts); the boxes come from
 * the glyphs that draw the matched characters (char-quads.ts).
 *
 * Besides the hits there are places that are only OFFERED: a term that runs on
 * into the next column (continued.ts), and places that look related to it
 * (related.ts). Nothing offered is ever marked by itself.
 */

import type { PdfRect, TextMatch } from '@shared/types';
import { placeSlices } from './char-quads';
import type { RunSlice } from './char-quads';
import { crossesColumn, splitHits } from './continued';
import { findRanges, originalText } from './page-search-text';
import type { CharRange, CharRef, PageSearchText } from './page-search-text';
import type { PageTextMap } from './page-text-map';
import { relatedRanges } from './related';

export interface PageHit {
  match: TextMatch;
  /** The stretch of the page's characters the hit covers; two stretches when the term is split. */
  ranges: CharRange[];
  /** True when a run's glyphs were not known and the whole run is boxed. */
  approximate: boolean;
  /** Indices of the glyphs that draw the hit, into the page's glyph list. */
  glyphs: number[];
}

/** Why a place is offered rather than marked. */
export type OfferReason = 'next-column' | 'related';

export interface OfferedHit {
  hit: PageHit;
  reason: OfferReason;
}

export interface PageFind {
  hits: PageHit[];
  /** Hits that could not be placed on the page (vertical writing). */
  unplaced: number;
  /** The term running on into the next column: offered, not marked. */
  offered: OfferedHit[];
}

/** The range as one slice per run it crosses. */
export function slicesOf(refs: readonly CharRef[], range: CharRange): RunSlice[] {
  const slices: RunSlice[] = [];
  for (let index = range.first; index <= range.last; index += 1) {
    const ref = refs[index];
    if (ref === undefined) continue;
    const open = slices.at(-1);
    if (open?.run === ref.run && open.to === ref.char) open.to = ref.char + 1;
    else slices.push({ run: ref.run, from: ref.char, to: ref.char + 1 });
  }
  return slices;
}

/** True when every letter of the hit is text a reader of the page cannot see. */
function allHidden(map: PageTextMap, glyphs: readonly number[]): boolean {
  return glyphs.length > 0 && glyphs.every((index) => map.glyphs[index]?.hidden === true);
}

/** Side of the box a hit off the page is marked with, in points. */
const EDGE_MARK = 12;

/**
 * A hit drawn wholly off the page has nowhere to put a black box. Its mark is a
 * small box on the page, at the edge nearest the text: redacting it rebuilds
 * the page as a picture, and what was off the page is not in a picture of it.
 */
function edgeQuads(map: PageTextMap, glyphs: readonly number[], quads: PdfRect[]): PdfRect[] {
  const view = map.view;
  const [first] = quads;
  const offPage = glyphs.length > 0 && glyphs.every((index) => map.glyphs[index]?.offPage === true);
  if (!offPage || view === undefined || first === undefined) return quads;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = view;
  const clamp = (value: number, low: number, high: number): number =>
    Math.min(Math.max(value, low), Math.max(low, high - EDGE_MARK));
  return [
    {
      x: clamp(first.x, x0, x1),
      y: clamp(first.y, y0, y1),
      width: EDGE_MARK,
      height: EDGE_MARK,
    },
  ];
}

/** One or two stretches of the page as a hit, or null when they cannot be placed. */
export function hitFor(
  map: PageTextMap,
  text: PageSearchText,
  ranges: readonly CharRange[],
  page: number,
  index: number
): PageHit | null {
  const placed = placeSlices(
    map,
    ranges.flatMap((range) => slicesOf(text.refs, range))
  );
  if (placed.unplaced || placed.quads.length === 0) return null;
  const words = ranges.map((range) => originalText(map, text.refs, range)).join(' ');
  const quads = edgeQuads(map, placed.glyphs, placed.quads);
  const match: TextMatch = { page, text: words, index, quads };
  if (allHidden(map, placed.glyphs)) match.hidden = true;
  return { match, ranges: [...ranges], approximate: placed.approximate, glyphs: placed.glyphs };
}

interface Found {
  hits: PageHit[];
  offered: OfferedHit[];
  unplaced: number;
}

function place(
  found: Found,
  map: PageTextMap,
  text: PageSearchText,
  ranges: readonly CharRange[],
  page: number,
  startIndex: number,
  offer: boolean
): void {
  const hit = hitFor(map, text, ranges, page, startIndex + found.hits.length);
  if (hit === null) found.unplaced += 1;
  else if (offer) found.offered.push({ hit, reason: 'next-column' });
  else found.hits.push(hit);
}

/** Every hit for an already folded term on one page. `startIndex` continues the document-wide ordinal. */
export function findInPage(
  map: PageTextMap,
  text: PageSearchText,
  needle: string,
  page: number,
  startIndex: number
): PageFind {
  const found: Found = { hits: [], offered: [], unplaced: 0 };
  const ranges = findRanges(text, needle);
  for (const range of ranges) {
    place(found, map, text, [range], page, startIndex, crossesColumn(map, text, range));
  }
  for (const split of splitHits(map, text, needle, ranges)) {
    place(found, map, text, [split.head, split.tail], page, startIndex, split.how === 'column');
  }
  found.hits.sort((a, b) => (a.ranges[0]?.first ?? 0) - (b.ranges[0]?.first ?? 0));
  found.hits.forEach((hit, order) => {
    hit.match.index = startIndex + order;
  });
  return found;
}

/** True when the page holds the term at all, whole or in two pieces. Needs no glyph positions. */
export function mayHold(map: PageTextMap, text: PageSearchText, needle: string): boolean {
  return findRanges(text, needle).length > 0 || splitHits(map, text, needle, []).length > 0;
}

/**
 * Places on the page that look related to the term and were neither hit nor
 * already offered. `baseIndex` keeps their ordinals apart from the hits'.
 */
export function relatedHits(
  map: PageTextMap,
  text: PageSearchText,
  needle: string,
  found: PageFind,
  page: number,
  baseIndex: number
): OfferedHit[] {
  const taken = [...found.hits, ...found.offered.map((each) => each.hit)].flatMap(
    (hit) => hit.ranges
  );
  const offered: OfferedHit[] = [];
  for (const { range } of relatedRanges(text, needle, taken)) {
    const hit = hitFor(map, text, [range], page, baseIndex + offered.length);
    if (hit !== null) offered.push({ hit, reason: 'related' });
  }
  return offered;
}
