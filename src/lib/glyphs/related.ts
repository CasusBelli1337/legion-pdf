/**
 * The second look, for redaction: places that are probably the same thing the
 * attorney searched for but that the search itself did not hit.
 *
 * Searching "Daniel R. Ashford" marks that exact name. It does not mark
 * "D. Ashford", "Ashford's", "Ashf0rd" as a scanner read it, or "Ashfrod" as
 * someone typed it. Nothing here is ever marked automatically – these are
 * offered to the attorney, who decides.
 */

import type { CharRange, PageSearchText, SearchVariant } from './page-search-text';

export type RelatedReason = 'word' | 'lookalike' | 'spelling' | 'spaced';

export interface RelatedRange {
  range: CharRange;
  reason: RelatedReason;
}

/** Words too common to mean anything on their own. */
const COMMON = new Set(
  'the and for with from that this was were are not but his her its inc llc llp ltd corp company co mr mrs ms dr esq jr sr of to in on at by an or'.split(
    ' '
  )
);

/** A word of the term worth looking for alone: three letters, or four digits, and not a common word. */
function isTelling(word: string): boolean {
  if (COMMON.has(word)) return false;
  return /^\d+$/.test(word) ? word.length >= 4 : word.length >= 3;
}

function wordsOf(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
}

/** Letters a scanner confuses, made one: 0/o, 1/l/i, 5/s, 8/b, rn/m, vv/w. */
function lookalike(word: string): string {
  return word
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/[1i|!]/g, 'l')
    .replace(/5/g, 's')
    .replace(/8/g, 'b');
}

/** True when two neighbouring letters changing places turns `a` into `b`: "Ashfrod". */
function swapped(a: string, b: string): boolean {
  if (a.length < 5 || a.length !== b.length) return false;
  const at = [...a].findIndex((letter, index) => letter !== b[index]);
  return (
    at !== -1 && a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2)
  );
}

/**
 * The same name written otherwise. A letter exchanged for another one, added or
 * left out is a DIFFERENT name ("Halverson" the defendant, "Halvorsen" the
 * nonparty; "Hansen", "Hanson"), and offering it invites redacting the wrong
 * person. Only a family's plural ("the Ashfords") and one slip of the fingers
 * are the same name. Case and accents were settled when the text was folded.
 */
function sameName(term: string, pageWord: string): boolean {
  const plural = term.length >= 4 && (pageWord === `${term}s` || pageWord === `${term}es`);
  return plural || swapped(term, pageWord);
}

function reasonFor(pageWord: string, termWords: readonly string[]): RelatedReason | null {
  if (termWords.includes(pageWord)) return 'word';
  if (termWords.some((word) => lookalike(word) === lookalike(pageWord))) return 'lookalike';
  if (termWords.some((word) => sameName(word, pageWord))) return 'spelling';
  return null;
}

function rangeOf(variant: SearchVariant, start: number, end: number): CharRange | null {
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

function overlaps(range: CharRange, taken: readonly CharRange[]): boolean {
  return taken.some((other) => range.first <= other.last && other.first <= range.last);
}

/** Single words of the page that are, or look like, a telling word of the term. */
function relatedWords(variant: SearchVariant, termWords: readonly string[]): RelatedRange[] {
  const found: RelatedRange[] = [];
  for (const match of variant.text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const reason = reasonFor(match[0], termWords);
    const range =
      reason === null ? null : rangeOf(variant, match.index, match.index + match[0].length);
    if (reason !== null && range !== null) found.push({ range, reason });
  }
  return found;
}

/** The term with every blank and punctuation mark taken out, found in the page read the same way. */
function relatedSpaced(variant: SearchVariant, needle: string): RelatedRange[] {
  const squeezed = wordsOf(needle).join('');
  if (squeezed.length < 5) return [];
  let text = '';
  const at: number[] = [];
  for (let index = 0; index < variant.text.length; index += 1) {
    const char = variant.text[index] ?? '';
    if (!/[\p{L}\p{N}]/u.test(char)) continue;
    text += char;
    at.push(index);
  }
  const found: RelatedRange[] = [];
  for (let hit = text.indexOf(squeezed); hit !== -1; hit = text.indexOf(squeezed, hit + 1)) {
    const range = rangeOf(variant, at[hit] ?? 0, (at[hit + squeezed.length - 1] ?? 0) + 1);
    if (range !== null) found.push({ range, reason: 'spaced' });
  }
  return found;
}

/**
 * Places on the page that look related to the folded term and are not inside
 * any of `taken` (the hits the search already made). In page order, no overlaps.
 */
export function relatedRanges(
  text: PageSearchText,
  needle: string,
  taken: readonly CharRange[]
): RelatedRange[] {
  const variant = text.variants[0];
  if (variant === undefined) return [];
  const termWords = wordsOf(needle).filter(isTelling);
  const candidates = [...relatedSpaced(variant, needle), ...relatedWords(variant, termWords)];
  const kept: RelatedRange[] = [];
  for (const candidate of candidates.sort((a, b) => a.range.first - b.range.first)) {
    const used = [...taken, ...kept.map((entry) => entry.range)];
    if (!overlaps(candidate.range, used)) kept.push(candidate);
  }
  return kept;
}
