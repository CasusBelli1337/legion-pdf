/**
 * A page's text laid out for searching: folded (text-fold.ts), with a blank
 * wherever the page breaks a line, and with every folded character still
 * pointing at the character of the run it came from – so a hit can be turned
 * back into the exact glyphs that draw it.
 *
 * A line break is a blank ("Perrin" at the end of one line and "Vale" at the
 * start of the next is "Perrin Vale"). A break after a hyphen is read three
 * ways, because the page cannot say which was meant: as a blank, as nothing
 * ("self-" + "employed" is "self-employed"), and as a word the typesetter
 * split ("Hal-" + "verson" is "Halverson").
 */

import type { PageTextMap, TextRun } from './page-text-map';
import { fold, isWordChar } from '@shared/text-fold';

/** One character of the page, in reading order. */
export interface CharRef {
  run: number;
  char: number;
  /** True when the page breaks a line (or jumps) just before this character. */
  breakBefore: boolean;
}

export interface SearchVariant {
  /** Folded text, blanks collapsed. */
  text: string;
  /** Per character of `text`: index into `refs`, or -1 for a blank the page did not draw. */
  refs: Int32Array;
}

export interface PageSearchText {
  refs: CharRef[];
  variants: SearchVariant[];
}

interface Token {
  char: string;
  /** Index into `refs`, or one of the two break marks below. */
  ref: number;
  /** A blank pdfjs put between the letters of a letter-spaced word. */
  tracking?: boolean;
}

/**
 * "C O N F I D E N T I A L": a heading set with wide letter-spacing reaches
 * pdfjs as letters with a blank after each. Read as typed in the first reading
 * and as the word it is in the others.
 */
function isLetterSpaced(text: string): boolean {
  return /^\S(?: \S){2,}$/.test(text);
}

/** The page moves to another line, or jumps along this one. */
const LINE_BREAK = -1;
/** pdfjs reports a line end but the next run carries straight on: read as a blank AND as nothing. */
const TOUCHING = -2;

/** True when `next` does not simply carry on where `previous` stopped. */
function jumps(previous: TextRun, next: TextRun): boolean {
  const [a = 1, b = 0, , , e = 0, f = 0] = previous.transform;
  const length = Math.hypot(a, b) || 1;
  const dx = (next.transform[4] ?? 0) - e;
  const dy = (next.transform[5] ?? 0) - f;
  const along = (dx * a + dy * b) / length;
  const across = (dy * a - dx * b) / length;
  const height = Math.max(previous.height, next.height, 1);
  const gap = along - previous.width;
  return Math.abs(across) > height * 0.5 || gap > height || gap < -height;
}

interface Tokens {
  tokens: Token[];
  refs: CharRef[];
}

/** One run's characters, folded, each pointing back at the character it came from. */
function pushRun(out: Tokens, run: TextRun, runIndex: number, broke: boolean): void {
  const tracking = isLetterSpaced(run.str);
  for (let char = 0; char < run.str.length; char += 1) {
    out.refs.push({ run: runIndex, char, breakBefore: broke && char === 0 });
    for (const folded of fold(run.str[char] ?? '')) {
      const token: Token = { char: folded, ref: out.refs.length - 1 };
      out.tokens.push(tracking && folded === ' ' ? { ...token, tracking } : token);
    }
  }
}

/** A run of nothing but blanks, wider than two lines are tall: a gutter or a tab stop, not a word space. */
function isWideGap(run: TextRun, previous: TextRun): boolean {
  return run.str.trim() === '' && run.width > Math.max(previous.height, 1) * 2;
}

function pushBreak(out: Tokens, kind: number): void {
  if (out.tokens.length > 0) out.tokens.push({ char: ' ', ref: kind });
}

function tokensOf(map: PageTextMap): Tokens {
  const out: Tokens = { tokens: [], refs: [] };
  let previous: TextRun | null = null;
  let pendingBreak = false;
  let gap = false;
  map.runs.forEach(({ run }, runIndex) => {
    if (run.str === '') {
      pendingBreak ||= run.hasEOL === true;
      return;
    }
    if (previous !== null && isWideGap(run, previous)) {
      // pdfjs writes the gutter between two columns as one very wide blank: that is a break, not a space.
      gap = true;
      return;
    }
    const jumped = gap || (previous !== null && jumps(previous, run));
    const broke = pendingBreak || jumped;
    if (broke) pushBreak(out, jumped ? LINE_BREAK : TOUCHING);
    pushRun(out, run, runIndex, broke);
    previous = run;
    gap = false;
    pendingBreak = run.hasEOL === true;
  });
  return out;
}

type BreakReading = 'blank' | 'joined' | 'dehyphenated';

function nextWordChar(tokens: readonly Token[], from: number): boolean {
  for (let index = from; index < tokens.length; index += 1) {
    const char = tokens[index]?.char ?? ' ';
    if (char !== ' ') return isWordChar(char);
  }
  return false;
}

interface Output {
  chars: string[];
  refs: number[];
}

function dropTrailingBlanks(out: Output): void {
  while (out.chars.at(-1) === ' ') {
    out.chars.pop();
    out.refs.pop();
  }
}

/** True when the output ends "letter, hyphen" (blanks after it aside) and a letter follows. */
function splitsAWord(out: Output, tokens: readonly Token[], at: number): boolean {
  let end = out.chars.length - 1;
  while (end >= 0 && out.chars[end] === ' ') end -= 1;
  return (
    out.chars[end] === '-' && isWordChar(out.chars[end - 1] ?? ' ') && nextWordChar(tokens, at + 1)
  );
}

function pushBlank(out: Output, ref: number): void {
  if (out.chars.length > 0 && out.chars.at(-1) !== ' ') {
    out.chars.push(' ');
    out.refs.push(ref);
  }
}

function render(tokens: readonly Token[], reading: BreakReading): SearchVariant {
  const out: Output = { chars: [], refs: [] };
  tokens.forEach((token, index) => {
    if (token.tracking === true && reading !== 'blank') return;
    if (token.ref === TOUCHING && reading !== 'blank') dropTrailingBlanks(out);
    else if (token.ref === LINE_BREAK && reading !== 'blank' && splitsAWord(out, tokens, index)) {
      dropTrailingBlanks(out);
      if (reading === 'dehyphenated') {
        out.chars.pop();
        out.refs.pop();
      }
    } else if (token.char === ' ') pushBlank(out, Math.max(token.ref, LINE_BREAK));
    else {
      out.chars.push(token.char);
      out.refs.push(token.ref);
    }
  });
  return { text: out.chars.join(''), refs: Int32Array.from(out.refs) };
}

export function searchTextOf(map: PageTextMap): PageSearchText {
  const { tokens, refs } = tokensOf(map);
  const blank = render(tokens, 'blank');
  const joined = render(tokens, 'joined');
  // The other two readings differ only when a line really ends on a hyphen.
  const variants =
    joined.text === blank.text ? [blank] : [blank, joined, render(tokens, 'dehyphenated')];
  return { refs, variants };
}

/** A hit: the first and last character of the page it covers (both included). */
export interface CharRange {
  first: number;
  last: number;
}

function rangeAt(variant: SearchVariant, start: number, end: number): CharRange | null {
  let first = -1;
  let last = -1;
  for (let index = start; index < end; index += 1) {
    const ref = variant.refs[index] ?? -1;
    if (ref === -1) continue;
    if (first === -1) first = ref;
    last = ref;
  }
  return first === -1 ? null : { first, last };
}

/** Every place the folded term occurs, across all readings of the page, in page order. */
export function findRanges(text: PageSearchText, needle: string): CharRange[] {
  if (needle === '') return [];
  const found = new Map<string, CharRange>();
  for (const variant of text.variants) {
    // One character on at a time: in "0000" the term "000" is there twice, and both must be covered.
    for (
      let at = variant.text.indexOf(needle);
      at !== -1;
      at = variant.text.indexOf(needle, at + 1)
    ) {
      const range = rangeAt(variant, at, at + needle.length);
      if (range !== null) found.set(`${range.first}-${range.last}`, range);
    }
  }
  return [...found.values()].sort((a, b) => a.first - b.first || a.last - b.last);
}

/** The page's own characters for a range, a line break written as one blank. */
export function originalText(map: PageTextMap, refs: readonly CharRef[], range: CharRange): string {
  let text = '';
  for (let index = range.first; index <= range.last; index += 1) {
    const ref = refs[index];
    if (ref === undefined) continue;
    if (ref.breakBefore && index > range.first && !text.endsWith(' ')) text += ' ';
    text += map.runs[ref.run]?.run.str[ref.char] ?? '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** Characters that are no letter of any alphabet: private-use codes, control codes, the "unknown" mark. */
const NOT_LETTERS = /[\p{Co}\p{Cc}\p{Cn}\ufffd]/gu;

/**
 * True when much of the page's text did not come out as letters: its fonts do
 * not say which letter each glyph is, so what the page shows cannot be searched.
 */
export function looksUnreadable(text: PageSearchText): boolean {
  const all = (text.variants[0]?.text ?? '').replace(/ /g, '');
  const garbled = all.match(NOT_LETTERS)?.length ?? 0;
  return garbled >= 5 && garbled > all.length * 0.2;
}
