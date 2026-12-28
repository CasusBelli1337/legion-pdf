/**
 * Which words an edit took away: the old paragraph against the new one, word
 * by word, as runs of old words and what stands in their place. "Declaration of
 * John Smith in support" rewritten as "Declaration of J. Doe in support" took
 * away "John Smith" (now "J. Doe") – the phrase a bookmark might still hold.
 */

import { foldedPhrase } from './copy-match';

export interface ReplacedPhrase {
  /** The old words, as the page had them. */
  old: string;
  /** What took their place; '' when they were simply removed. */
  new: string;
}

/** Past this many word pairs the comparison keeps only the common start and end. */
const MOST_PAIRS = 2_000_000;

/** Words a phrase can be made of alone and still be worth looking for nowhere. */
const SMALL_WORDS = new Set(
  'a an and are as at be but by for from had has have in is it not of on or that the this to was were with'.split(
    ' '
  )
);

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== '');
}

/**
 * A phrase is worth looking for when it says something: three letters or
 * digits at least, and not only small words – "the" is in every bookmark.
 */
export function worthFinding(phrase: string): boolean {
  const folded = foldedPhrase(phrase);
  const letters = folded.replace(/[^\p{L}\p{N}]/gu, '');
  if (letters.length < 3) return false;
  return wordsOf(folded).some((word) => !SMALL_WORDS.has(word.replace(/[^\p{L}\p{N}]/gu, '')));
}

/** Longest-common-subsequence table over folded words, filled from the end. */
function commonTable(old: readonly string[], now: readonly string[]): Uint32Array {
  const width = now.length + 1;
  const table = new Uint32Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        old[i] === now[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  return table;
}

interface Run {
  old: string[];
  now: string[];
}

type Move = 'keep' | 'insert' | 'delete';

/** One step of the walk through the table: keep a shared word, or take one from either side. */
function moveAt(
  old: readonly string[],
  now: readonly string[],
  table: Uint32Array,
  i: number,
  j: number
): Move {
  if (i >= old.length) return 'insert';
  if (j >= now.length) return 'delete';
  if (old[i] === now[j]) return 'keep';
  const width = now.length + 1;
  const skipNew = table[i * width + j + 1] ?? 0;
  const skipOld = table[(i + 1) * width + j] ?? 0;
  return skipNew >= skipOld ? 'insert' : 'delete';
}

/** Every move from the start of both lists to their ends. */
function movesOf(old: readonly string[], now: readonly string[]): Move[] {
  const table = commonTable(old, now);
  const moves: Move[] = [];
  for (let i = 0, j = 0; i < old.length || j < now.length;) {
    const move = moveAt(old, now, table, i, j);
    moves.push(move);
    if (move !== 'insert') i += 1;
    if (move !== 'delete') j += 1;
  }
  return moves;
}

/** Walks the moves, gathering each stretch of old words that did not survive. */
function runsOf(oldWords: readonly string[], newWords: readonly string[]): Run[] {
  const runs: Run[] = [{ old: [], now: [] }];
  const old = [...oldWords];
  const now = [...newWords];
  for (const move of movesOf(oldWords.map(foldedPhrase), newWords.map(foldedPhrase))) {
    const open = runs.at(-1) as Run;
    if (move === 'keep') {
      old.shift();
      now.shift();
      if (open.old.length > 0 || open.now.length > 0) runs.push({ old: [], now: [] });
    } else if (move === 'insert') open.now.push(now.shift() ?? '');
    else open.old.push(old.shift() ?? '');
  }
  return runs.filter((run) => run.old.length > 0);
}

/** How many words the two lists share from the start (or, reversed, from the end). */
function sharedRun(first: readonly string[], second: readonly string[], limit: number): number {
  let count = 0;
  while (count < limit && foldedPhrase(first[count] ?? '') === foldedPhrase(second[count] ?? '')) {
    count += 1;
  }
  return count;
}

/** The common start and end kept, the middle reported as one run. */
function middleRun(oldWords: readonly string[], newWords: readonly string[]): Run[] {
  const shortest = Math.min(oldWords.length, newWords.length);
  const start = sharedRun(oldWords, newWords, shortest);
  const end = sharedRun([...oldWords].reverse(), [...newWords].reverse(), shortest - start);
  const old = oldWords.slice(start, oldWords.length - end);
  return old.length === 0 ? [] : [{ old, now: newWords.slice(start, newWords.length - end) }];
}

/** The runs of old words the new text no longer has, and what replaced each. */
export function replacedPhrases(oldText: string, newText: string): ReplacedPhrase[] {
  const oldWords = wordsOf(oldText);
  const newWords = wordsOf(newText);
  const runs =
    oldWords.length * newWords.length > MOST_PAIRS
      ? middleRun(oldWords, newWords)
      : runsOf(oldWords, newWords);
  return runs
    .map((run) => ({ old: run.old.join(' '), new: run.now.join(' ') }))
    .filter((phrase) => worthFinding(phrase.old));
}
