/**
 * Which words of an edited paragraph are the words that were already there:
 * a longest common subsequence over the two lists of words, so an untouched
 * word keeps its own glyphs and only the changed ones are set again.
 */

/** How many leading entries two lists share. */
function sharedHead(old: readonly string[], next: readonly string[]): number {
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
  return head;
}

/** How many trailing entries two lists share, not counting the first `head` of either. */
function sharedTail(old: readonly string[], next: readonly string[], head: number): number {
  const most = Math.min(old.length, next.length) - head;
  let tail = 0;
  while (tail < most && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  return tail;
}

/** Lengths of the longest common subsequences of every pair of suffixes, row by row. */
function suffixTable(old: readonly string[], next: readonly string[]): Uint16Array {
  const width = next.length + 1;
  const table = new Uint16Array((old.length + 1) * width);
  for (let row = old.length - 1; row >= 0; row -= 1) {
    for (let column = next.length - 1; column >= 0; column -= 1) {
      const below = table[(row + 1) * width + column] ?? 0;
      const right = table[row * width + column + 1] ?? 0;
      const both = (table[(row + 1) * width + column + 1] ?? 0) + 1;
      table[row * width + column] = old[row] === next[column] ? both : Math.max(below, right);
    }
  }
  return table;
}

/** Pairs of indices (old, next) on a longest common subsequence of two lists. */
function commonPairs(old: readonly string[], next: readonly string[]): [number, number][] {
  const table = suffixTable(old, next);
  const width = next.length + 1;
  const pairs: [number, number][] = [];
  let row = 0;
  let column = 0;
  while (row < old.length && column < next.length) {
    const below = table[(row + 1) * width + column] ?? 0;
    const right = table[row * width + column + 1] ?? 0;
    if (old[row] === next[column]) pairs.push([row++, column++]);
    else if (below >= right) row += 1;
    else column += 1;
  }
  return pairs;
}

/** For each of `next`, the index in `old` it matches (a longest common subsequence), or -1. */
export function matchKeys(old: readonly string[], next: readonly string[]): number[] {
  const match = new Array<number>(next.length).fill(-1);
  // An edit touches a few words of a paragraph: what is shared at both ends needs no table.
  const head = sharedHead(old, next);
  const tail = sharedTail(old, next, head);
  for (let index = 0; index < head; index += 1) match[index] = index;
  for (let back = 1; back <= tail; back += 1) match[next.length - back] = old.length - back;
  const middle = commonPairs(
    old.slice(head, old.length - tail),
    next.slice(head, next.length - tail)
  );
  for (const [row, column] of middle) match[head + column] = head + row;
  return match;
}
