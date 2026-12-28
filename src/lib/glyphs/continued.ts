/**
 * A term the page does not write in one go: its first words end a line and the
 * rest start another line that is NOT the next thing in the file.
 *
 * Text is matched in the order the file draws it. That is reading order for
 * most pages, but not for all: a producer may draw a two-column page row by
 * row, so the line under "Bartholomew" in the left column is drawn after a
 * line of the right column. And a name can run from the foot of one column to
 * the head of the next, or from the foot of one page to the head of the next.
 *
 * So the term is also looked for in two pieces, by where the lines sit:
 *  - the rest starts the line just below, in the same column: one hit;
 *  - the rest starts a line higher up and to the right (the next column), or
 *    the next page: OFFERED to the attorney, never marked by itself – the two
 *    pieces may be neighbours by accident.
 */

import type { CharRange, PageSearchText, SearchVariant } from './page-search-text';
import type { PageTextMap, TextRun } from './page-text-map';
import { isWordChar } from '@shared/text-fold';

/** The first `words` words of the term (a head), or what follows them (a tail). */
export interface TermPiece {
  range: CharRange;
  words: number;
}

function rangeAt(variant: SearchVariant, start: number, end: number): CharRange | null {
  const refs = [...variant.refs.slice(start, end)].filter((ref) => ref >= 0);
  const first = refs[0];
  const last = refs.at(-1);
  return first === undefined || last === undefined ? null : { first, last };
}

/** True when position `at` of the text is a line break (or an end of the text). */
function isBreak(variant: SearchVariant, at: number): boolean {
  if (at < 0 || at >= variant.text.length) return true;
  return variant.text[at] === ' ' && (variant.refs[at] ?? -1) < 0;
}

function boundary(variant: SearchVariant, at: number): boolean {
  return at < 0 || at >= variant.text.length || !isWordChar(variant.text[at] ?? ' ');
}

function occurrences(text: string, part: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) found.push(at);
  return found;
}

/** Every way of cutting the term between two of its words. */
function cuts(needle: string): { head: string; tail: string; words: number }[] {
  const words = needle.split(' ');
  return words.slice(1).map((_, index) => ({
    head: words.slice(0, index + 1).join(' '),
    tail: words.slice(index + 1).join(' '),
    words: index + 1,
  }));
}

/** Places where the first words of the term END a line. */
export function headsAtLineEnd(text: PageSearchText, needle: string): TermPiece[] {
  const variant = text.variants[0];
  if (variant === undefined) return [];
  const pieces: TermPiece[] = [];
  for (const { head, words } of cuts(needle)) {
    for (const at of occurrences(variant.text, head)) {
      if (!boundary(variant, at - 1) || !isBreak(variant, at + head.length)) continue;
      const range = rangeAt(variant, at, at + head.length);
      if (range !== null) pieces.push({ range, words });
    }
  }
  return pieces;
}

/** Places where the last words of the term START a line. */
export function tailsAtLineStart(text: PageSearchText, needle: string): TermPiece[] {
  const variant = text.variants[0];
  if (variant === undefined) return [];
  const pieces: TermPiece[] = [];
  for (const { tail, words } of cuts(needle)) {
    for (const at of occurrences(variant.text, tail)) {
      if (!isBreak(variant, at - 1) || !boundary(variant, at + tail.length)) continue;
      const range = rangeAt(variant, at, at + tail.length);
      if (range !== null) pieces.push({ range, words });
    }
  }
  return pieces;
}

export type Continuation = 'line' | 'column';

export interface SplitHit {
  head: CharRange;
  tail: CharRange;
  how: Continuation;
}

function runOf(map: PageTextMap, text: PageSearchText, ref: number): TextRun | null {
  const run = map.runs[text.refs[ref]?.run ?? -1]?.run ?? null;
  // Turned text is left to the ordinary matcher; "below" and "right" mean nothing sure there.
  return run === null || Math.abs(run.transform[1] ?? 0) > 0.01 ? null : run;
}

/** Where a character's line sits: its baseline, its height, and where the line starts. */
interface LinePlace {
  left: number;
  baseline: number;
  height: number;
}

function lineOf(map: PageTextMap, text: PageSearchText, ref: number): LinePlace | null {
  const own = runOf(map, text, ref);
  let start = ref;
  while (start > 0 && text.refs[start]?.breakBefore !== true) start -= 1;
  const first = runOf(map, text, start);
  if (own === null || first === null) return null;
  return {
    left: first.transform[4] ?? 0,
    baseline: own.transform[5] ?? 0,
    height: Math.max(own.height, 1),
  };
}

/** Lines of one column start within this many line heights of each other (an indent, a hanging line). */
const SAME_COLUMN = 3;

/** How the line `tail` starts continues the line `head` ends, if it does. */
function continuation(head: LinePlace, tail: LinePlace): Continuation | null {
  const height = Math.max(head.height, tail.height);
  const down = head.baseline - tail.baseline;
  const across = tail.left - head.left;
  const sameColumn = Math.abs(across) <= height * SAME_COLUMN;
  if (sameColumn && down >= height * 0.5 && down <= height * 3.5) return 'line';
  if (!sameColumn && across > 0 && down <= -height * 1.5) return 'column';
  return null;
}

/**
 * The term found in two pieces on one page. `taken` are the hits the ordinary
 * matcher made; a pair inside one of them is not reported again.
 */
export function splitHits(
  map: PageTextMap,
  text: PageSearchText,
  needle: string,
  taken: readonly CharRange[]
): SplitHit[] {
  const heads = headsAtLineEnd(text, needle);
  if (heads.length === 0) return [];
  const tails = tailsAtLineStart(text, needle);
  const found: SplitHit[] = [];
  const used = new Set<number>();
  for (const head of heads) {
    const from = lineOf(map, text, head.range.last);
    if (from === null) continue;
    for (const tail of tails) {
      if (tail.words !== head.words || used.has(tail.range.first)) continue;
      const whole = { first: head.range.first, last: tail.range.last };
      if (taken.some((hit) => hit.first <= whole.first && hit.last >= whole.last)) continue;
      const to = lineOf(map, text, tail.range.first);
      const how = to === null ? null : continuation(from, to);
      if (how === null) continue;
      used.add(tail.range.first);
      found.push({ head: head.range, tail: tail.range, how });
      break;
    }
  }
  return found;
}

/**
 * True when an ordinary hit runs on from the foot of one column to the head of
 * the next: somewhere inside it the page jumps UP to a line further right.
 */
export function crossesColumn(map: PageTextMap, text: PageSearchText, range: CharRange): boolean {
  for (let ref = range.first + 1; ref <= range.last; ref += 1) {
    if (text.refs[ref]?.breakBefore !== true) continue;
    const before = lineOf(map, text, ref - 1);
    const after = lineOf(map, text, ref);
    if (before !== null && after !== null && continuation(before, after) === 'column') return true;
  }
  return false;
}
