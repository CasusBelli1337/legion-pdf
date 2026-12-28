/**
 * Finding words in a short piece of text the way search finds them on a page:
 * folded (shared/text-fold.ts – curly quotes, ligatures, accents, case), runs of
 * blanks read as one, and only whole words. A bookmark that says "I.⇥INTRODUCTION"
 * holds the heading "I. INTRODUCTION"; "Smith" is not inside "Smithson".
 *
 * Every folded character keeps the span of the original it came from, so a
 * match can be cut out of, or replaced in, the text exactly as it is written.
 */

import { fold, isWordChar } from '@shared/text-fold';

export interface FoldedText {
  /** Folded, blanks collapsed to one space, trimmed. */
  text: string;
  /** Per folded character: where its original character starts and ends. */
  from: number[];
  to: number[];
}

export function foldMapped(original: string): FoldedText {
  const chars: string[] = [];
  const from: number[] = [];
  const to: number[] = [];
  let index = 0;
  for (const point of original) {
    const end = index + point.length;
    for (const char of fold(point)) {
      if (char === ' ' && (chars.length === 0 || chars.at(-1) === ' ')) continue;
      chars.push(char);
      from.push(index);
      to.push(end);
    }
    index = end;
  }
  if (chars.at(-1) === ' ') {
    chars.pop();
    from.pop();
    to.pop();
  }
  return { text: chars.join(''), from, to };
}

/** The folded form a phrase is compared in. */
export function foldedPhrase(phrase: string): string {
  return foldMapped(phrase).text;
}

/** True when the two read as the same words. */
export function sameWords(first: string, second: string): boolean {
  const folded = foldedPhrase(first);
  return folded !== '' && folded === foldedPhrase(second);
}

function wordEdgeOk(text: string, at: number, inside: string | undefined): boolean {
  if (inside === undefined || !isWordChar(inside)) return true;
  const outside = text[at];
  return outside === undefined || !isWordChar(outside);
}

/** Where `phrase` (already folded) stands as whole words in `folded`, as folded index ranges. */
function foldedRanges(folded: string, phrase: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  if (phrase === '') return ranges;
  for (let at = folded.indexOf(phrase); at >= 0; at = folded.indexOf(phrase, at + 1)) {
    const end = at + phrase.length;
    if (wordEdgeOk(folded, at - 1, phrase[0]) && wordEdgeOk(folded, end, phrase.at(-1))) {
      ranges.push([at, end]);
      at = end - 1;
    }
  }
  return ranges;
}

/** True when `text` holds `phrase` as whole words. */
export function holdsPhrase(text: string, phrase: string): boolean {
  return foldedRanges(foldMapped(text).text, foldedPhrase(phrase)).length > 0;
}

/** Blanks made single, the ends trimmed: a title must not keep the hole a cut left. */
export function tidy(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:)])/g, '$1')
    .trim();
}

/** `text` with every whole-word copy of `phrase` replaced by `replacement` ('' cuts it out). */
export function replacePhrase(text: string, phrase: string, replacement: string): string {
  const folded = foldMapped(text);
  const ranges = foldedRanges(folded.text, foldedPhrase(phrase));
  let result = '';
  let kept = 0;
  for (const [start, end] of ranges) {
    const cutFrom = folded.from[start] ?? kept;
    const cutTo = folded.to[end - 1] ?? cutFrom;
    result += text.slice(kept, cutFrom) + replacement;
    kept = cutTo;
  }
  return tidy(result + text.slice(kept));
}
