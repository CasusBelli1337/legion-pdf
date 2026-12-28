/**
 * Which glyph draws each character of a page's text.
 *
 * pdfjs gives the text as runs (`getTextContent`) and, separately, the glyphs
 * with their positions (the operator list). Both come out in content-stream
 * order, so the two are zipped here: every character of every run is tied to
 * the glyph that draws it. A run that cannot be tied with certainty is left
 * untied and says so – callers then cover the WHOLE run rather than guess where
 * a word inside it sits, because a mark that is too big is safe and a mark that
 * is beside the word is a leak.
 */

import type { PdfRect } from '@shared/types';
import type { PageGlyph } from './glyph-walk';

/** The slice of a pdfjs text item this needs; entries without `str` are markers. */
export interface TextRun {
  str: string;
  /** PDF-space text matrix [a, b, c, d, e, f]; (e, f) is the baseline origin. */
  transform: readonly number[];
  /** Advance width of the whole run, in PDF points. */
  width: number;
  /** Run height, in PDF points. */
  height: number;
  /** True when pdfjs saw the line end after this run. */
  hasEOL?: boolean;
}

export interface MappedRun {
  run: TextRun;
  /** Index into `glyphs` per character of `run.str`; -1 for a character no glyph draws. */
  glyphOf: Int32Array;
  /** False when the run could not be tied to its glyphs. */
  tied: boolean;
}

export interface PageTextMap {
  /** One entry per pdfjs text-content item, markers included (as empty runs), so indices agree. */
  runs: MappedRun[];
  glyphs: readonly PageGlyph[];
  /** The page's box, [x0, y0, x1, y1], when known. */
  view?: readonly number[];
}

const EMPTY_RUN: TextRun = { str: '', transform: [1, 0, 0, 1, 0, 0], width: 0, height: 0 };

export function isTextRun(entry: unknown): entry is TextRun {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as { str?: unknown; transform?: unknown };
  return typeof candidate.str === 'string' && Array.isArray(candidate.transform);
}

/** Letters only, in one normal form: the key both sides are compared by. */
function keyOf(text: string): string {
  return text.normalize('NFKD').replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, '');
}

interface GlyphKeys {
  /** Every glyph's key, concatenated. */
  text: string;
  /** Which glyph each character of `text` came from. */
  glyph: number[];
}

function glyphKeys(glyphs: readonly PageGlyph[]): GlyphKeys {
  let text = '';
  const glyph: number[] = [];
  glyphs.forEach((entry, index) => {
    const key = keyOf(entry.unicode);
    text += key;
    for (let at = 0; at < key.length; at += 1) glyph.push(index);
  });
  return { text, glyph };
}

interface RunKey {
  text: string;
  /** Which character of the run each character of `text` came from. */
  char: number[];
}

function runKey(str: string): RunKey {
  let text = '';
  const char: number[] = [];
  for (let index = 0; index < str.length; index += 1) {
    const key = keyOf(str[index] ?? '');
    text += key;
    for (let at = 0; at < key.length; at += 1) char.push(index);
  }
  return { text, char };
}

/** How far from the run's own box a tied glyph may start: half a line plus a little. */
function reachOf(run: TextRun): number {
  return Math.max(run.height, 4) * 0.6 + 2;
}

/** True when the glyph starts inside the run's box (grown by `reach`). */
function startsInside(glyph: PageGlyph, run: TextRun): boolean {
  const [a = 1, b = 0, , , e = 0, f = 0] = run.transform;
  const length = Math.hypot(a, b) || 1;
  const dx = glyph.origin.x - e;
  const dy = glyph.origin.y - f;
  const along = (dx * a + dy * b) / length;
  const across = (dy * a - dx * b) / length;
  const reach = reachOf(run);
  return along >= -reach && along <= run.width + reach && Math.abs(across) <= reach;
}

/** How far ahead of the pointer a run may be looked for before it is called untied. */
const LOOKAHEAD = 4000;

/** Where in the glyph keys this run starts, or -1. The first and last glyph must sit in the run's box. */
function locate(
  keys: GlyphKeys,
  glyphs: readonly PageGlyph[],
  key: RunKey,
  run: TextRun,
  from: number
): number {
  const limit = from + LOOKAHEAD;
  for (let at = keys.text.indexOf(key.text, from); at !== -1 && at <= limit;) {
    const first = glyphs[keys.glyph[at] ?? -1];
    const last = glyphs[keys.glyph[at + key.text.length - 1] ?? -1];
    if (
      first !== undefined &&
      last !== undefined &&
      startsInside(first, run) &&
      startsInside(last, run)
    ) {
      return at;
    }
    at = keys.text.indexOf(key.text, at + 1);
  }
  return -1;
}

function tie(run: TextRun, key: RunKey, keys: GlyphKeys, at: number): MappedRun {
  const glyphOf = new Int32Array(run.str.length).fill(-1);
  key.char.forEach((char, offset) => {
    // A character that folds to several letters keeps the first glyph; a ligature's letters share one.
    if (glyphOf[char] === -1) glyphOf[char] = keys.glyph[at + offset] ?? -1;
  });
  return { run, glyphOf, tied: true };
}

function untied(run: TextRun, tiedAnyway: boolean): MappedRun {
  return { run, glyphOf: new Int32Array(run.str.length).fill(-1), tied: tiedAnyway };
}

/**
 * Tie every run to its glyphs. `items` is pdfjs' whole item list; an entry that
 * is not text becomes an empty run so the indices stay those of the text layer.
 */
export function mapPageText(items: readonly unknown[], glyphs: readonly PageGlyph[]): PageTextMap {
  const keys = glyphKeys(glyphs);
  let pointer = 0;
  const runs = items.map((item): MappedRun => {
    if (!isTextRun(item)) return untied(EMPTY_RUN, true);
    const key = runKey(item.str);
    // Nothing but blanks: no glyph to find, and nothing to cover either.
    if (key.text === '') return untied(item, true);
    const at = locate(keys, glyphs, key, item, pointer);
    if (at === -1) return untied(item, false);
    pointer = at + key.text.length;
    return tie(item, key, keys, at);
  });
  return { runs: [...runs, ...offPageRuns(glyphs)], glyphs };
}

/**
 * Text drawn off the page. pdfjs does not report it as page text at all, but it
 * is in the file and comes out of any other reader – so it is added here as runs
 * of its own, AFTER pdfjs' items (the text layer's indices do not move).
 */
function offPageRuns(glyphs: readonly PageGlyph[]): MappedRun[] {
  const runs: MappedRun[] = [];
  let open: { str: string; glyphOf: number[]; first: PageGlyph; last: PageGlyph } | null = null;
  const close = (): void => {
    if (open === null) return;
    const { first, last } = open;
    const size = Math.max(first.size, 1);
    const [cos, sin] = [Math.cos(first.angle), Math.sin(first.angle)];
    const width =
      Math.hypot(last.origin.x - first.origin.x, last.origin.y - first.origin.y) +
      Math.max(last.box.width * Math.abs(cos), last.box.height * Math.abs(sin));
    runs.push({
      run: {
        str: open.str,
        transform: [
          cos * size,
          sin * size,
          -sin * size,
          cos * size,
          first.origin.x,
          first.origin.y,
        ],
        width,
        height: size,
        hasEOL: true,
      },
      glyphOf: Int32Array.from(open.glyphOf),
      tied: true,
    });
    open = null;
  };
  glyphs.forEach((glyph, index) => {
    const follows =
      open !== null &&
      Math.abs(glyph.origin.y - open.last.origin.y) < open.last.size * 0.5 &&
      Math.abs(glyph.angle - open.last.angle) < 0.02;
    if (!glyph.offPage || !follows) close();
    if (!glyph.offPage || glyph.unicode === '') return;
    open ??= { str: '', glyphOf: [], first: glyph, last: glyph };
    open.str += glyph.unicode;
    for (let at = 0; at < glyph.unicode.length; at += 1) open.glyphOf.push(index);
    open.last = glyph;
  });
  close();
  return runs;
}

/** A map with no glyph positions at all: every run with letters in it is untied. */
export function unmappedPageText(items: readonly unknown[]): PageTextMap {
  return mapPageText(items, []);
}

/** The whole run's box, generous above and below, for a run that could not be tied. */
export function wholeRunBox(run: TextRun): PdfRect {
  const [a = 1, b = 0, , , e = 0, f = 0] = run.transform;
  const length = Math.hypot(a, b) || 1;
  const ux = a / length;
  const uy = b / length;
  const height = Math.max(run.height, 1);
  const corners = [
    [0, -0.3 * height],
    [run.width, -0.3 * height],
    [run.width, height],
    [0, height],
  ].map(([along = 0, across = 0]) => ({
    x: e + ux * along - uy * across,
    y: f + uy * along + ux * across,
  }));
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  return {
    x: left,
    y: bottom,
    width: Math.max(Math.max(...xs) - left, 0.01),
    height: Math.max(Math.max(...ys) - bottom, 0.01),
  };
}
