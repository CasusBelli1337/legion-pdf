/**
 * The boxes around a stretch of a page's characters – the one answer Find
 * highlights, search-and-redact marks and the selection menu's Redact,
 * Highlight and Comment all draw from.
 *
 * A box is the union of whole glyph cells, never a share of a run's width. A
 * ligature is one glyph, so asking for the "f" of "fi" gives the whole "fi".
 * When the glyphs of a run are not known, the whole run is boxed and the answer
 * says it is approximate. Vertical writing is refused, not guessed.
 */

import type { PdfRect } from '@shared/types';
import type { PageGlyph } from './glyph-walk';
import { wholeRunBox } from './page-text-map';
import type { PageTextMap } from './page-text-map';

/** Characters [from, to) of one run. */
export interface RunSlice {
  run: number;
  from: number;
  to: number;
}

export interface PlacedText {
  /** One box per stretch of glyphs on one baseline, in PDF user space. Seamless within a line. */
  quads: PdfRect[];
  /** True when some run's glyphs were not known and the whole run was boxed instead. */
  approximate: boolean;
  /** True when the text cannot be placed at all (vertical writing). `quads` is then empty. */
  unplaced: boolean;
  /** The glyphs covered, as indices into the page's glyph list. */
  glyphs: number[];
}

function union(first: PdfRect, second: PdfRect): PdfRect {
  const left = Math.min(first.x, second.x);
  const bottom = Math.min(first.y, second.y);
  const right = Math.max(first.x + first.width, second.x + second.width);
  const top = Math.max(first.y + first.height, second.y + second.height);
  return { x: left, y: bottom, width: right - left, height: top - bottom };
}

/** True when `next` carries on along the same baseline as `previous`. */
function sameBaseline(previous: PageGlyph, next: PageGlyph): boolean {
  const turn = Math.abs(
    Math.atan2(Math.sin(next.angle - previous.angle), Math.cos(next.angle - previous.angle))
  );
  if (turn > 0.02) return false;
  const dx = next.origin.x - previous.origin.x;
  const dy = next.origin.y - previous.origin.y;
  const across = dy * Math.cos(previous.angle) - dx * Math.sin(previous.angle);
  return Math.abs(across) <= Math.max(previous.size, next.size, 1) * 0.5;
}

function glyphIndicesOf(map: PageTextMap, slice: RunSlice): number[] {
  const mapped = map.runs[slice.run];
  if (mapped === undefined) return [];
  const indices: number[] = [];
  for (
    let char = Math.max(0, slice.from);
    char < Math.min(slice.to, mapped.glyphOf.length);
    char += 1
  ) {
    const glyph = mapped.glyphOf[char] ?? -1;
    if (glyph !== -1 && indices.at(-1) !== glyph) indices.push(glyph);
  }
  return indices;
}

function hasLetters(map: PageTextMap, slice: RunSlice): boolean {
  return (map.runs[slice.run]?.run.str.slice(slice.from, slice.to).trim() ?? '') !== '';
}

/** Boxes of consecutive glyphs, one per baseline. */
function quadsOfGlyphs(glyphs: readonly PageGlyph[], indices: readonly number[]): PdfRect[] {
  const quads: PdfRect[] = [];
  let previous: PageGlyph | null = null;
  for (const index of indices) {
    const glyph = glyphs[index];
    if (glyph === undefined) continue;
    const last = quads.length - 1;
    const open = quads[last];
    if (previous !== null && open !== undefined && sameBaseline(previous, glyph)) {
      quads[last] = union(open, glyph.box);
    } else quads.push(glyph.box);
    previous = glyph;
  }
  return quads;
}

/** Where the given slices of the page's runs are drawn. */
export function placeSlices(map: PageTextMap, slices: readonly RunSlice[]): PlacedText {
  const placed: PlacedText = { quads: [], approximate: false, unplaced: false, glyphs: [] };
  const tied: number[] = [];
  for (const slice of slices) {
    const mapped = map.runs[slice.run];
    if (mapped === undefined || !hasLetters(map, slice)) continue;
    if (!mapped.tied) {
      placed.approximate = true;
      placed.quads.push(wholeRunBox(mapped.run));
      continue;
    }
    tied.push(...glyphIndicesOf(map, slice));
  }
  if (tied.some((index) => map.glyphs[index]?.uncertain === true)) {
    return { quads: [], approximate: false, unplaced: true, glyphs: [] };
  }
  placed.glyphs = tied;
  placed.quads.push(...quadsOfGlyphs(map.glyphs, tied));
  return placed;
}

/** How many OTHER letters and digits have the middle of their glyph inside `rect`: what a mark swallows beside its own text. */
export function extraGlyphsInside(map: PageTextMap, rect: PdfRect, own: readonly number[]): number {
  const mine = new Set(own);
  let extra = 0;
  map.glyphs.forEach((glyph, index) => {
    if (mine.has(index) || !/[\p{L}\p{N}]/u.test(glyph.unicode)) return;
    const x = glyph.box.x + glyph.box.width / 2;
    const y = glyph.box.y + glyph.box.height / 2;
    if (x > rect.x && x < rect.x + rect.width && y > rect.y && y < rect.y + rect.height) extra += 1;
  });
  return extra;
}

function shareInside(box: PdfRect, rect: PdfRect): number {
  const width = Math.min(box.x + box.width, rect.x + rect.width) - Math.max(box.x, rect.x);
  const height = Math.min(box.y + box.height, rect.y + rect.height) - Math.max(box.y, rect.y);
  const area = box.width * box.height;
  return width <= 0 || height <= 0 || area <= 0 ? 0 : (width * height) / area;
}

/** The middle of a glyph cell, where its ink is; the room above and below is not "part of a letter". */
function inkOf(glyph: PageGlyph): PdfRect {
  if (Math.abs(Math.sin(glyph.angle)) > 0.02) return glyph.box;
  const { x, y, width, height } = glyph.box;
  return { x, y: y + height * 0.15, width, height: height * 0.65 };
}

/**
 * True when a hand-drawn box takes only part of a word: it cuts through a
 * letter, or covers some letters of a word and stops before the next one.
 */
export function cutsAWord(map: PageTextMap, rect: PdfRect): boolean {
  let previous: { glyph: PageGlyph; share: number } | null = null;
  for (const glyph of map.glyphs) {
    if (!/[\p{L}\p{N}]/u.test(glyph.unicode)) {
      previous = null;
      continue;
    }
    const share = shareInside(inkOf(glyph), rect);
    if (share > 0.1 && share < 0.9) return true;
    const joined =
      previous !== null &&
      sameBaseline(previous.glyph, glyph) &&
      Math.abs(glyph.origin.x - previous.glyph.origin.x) +
        Math.abs(glyph.origin.y - previous.glyph.origin.y) <
        previous.glyph.size * 1.2;
    if (joined && previous !== null && previous.share >= 0.9 !== share >= 0.9) return true;
    previous = { glyph, share };
  }
  return false;
}
