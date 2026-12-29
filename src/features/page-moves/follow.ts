// #seam:page-moves
/**
 * The one rule for anything pinned to a page number while it waits to be
 * written into the file (a redaction mark, a placed signature, an e-signature
 * field): it moves with its page; it goes when its page goes; and when the
 * pages changed in a way nobody declared, it is dropped, because work that
 * MIGHT be on the wrong page must never be applied.
 */

import type { PageNews } from '@shared/types';

export interface Followed<T> {
  kept: T[];
  /** How many went: with their page, or all of them when the move is unknown. */
  dropped: number;
  /** True when they were dropped because the move could not be followed. */
  unfollowed: boolean;
}

export function followPages<T extends { page: number }>(
  items: readonly T[],
  move: PageNews,
  onPage: (item: T, page: number) => T = (item, page) => ({ ...item, page })
): Followed<T> {
  // Placed work is drawn over whatever the page says: a change under it takes nothing from it.
  if ('changed' in move) return { kept: [...items], dropped: 0, unfollowed: false };
  if ('unknown' in move) return { kept: [], dropped: items.length, unfollowed: items.length > 0 };
  const kept: T[] = [];
  for (const item of items) {
    const page = move.map[item.page - 1];
    // `undefined` is a page the map does not cover: gone, never guessed at.
    if (page === null || page === undefined) continue;
    kept.push(page === item.page ? item : onPage(item, page));
  }
  return { kept, dropped: items.length - kept.length, unfollowed: false };
}

/**
 * The sentence the attorney reads when work went away. `one` and `many` name
 * the thing ("redaction mark", "redaction marks").
 */
export function droppedNote(followed: Followed<unknown>, one: string, many: string): string | null {
  const count = followed.dropped;
  if (count === 0) return null;
  const things = count === 1 ? `1 ${one}` : `${count} ${many}`;
  if (followed.unfollowed) {
    return `The pages of this document changed in a way Legion PDF could not follow, so ${things} you had placed ${
      count === 1 ? 'was' : 'were'
    } removed. Nothing was applied. Place ${count === 1 ? 'it' : 'them'} again.`;
  }
  return `${things} ${count === 1 ? 'was on a page' : 'were on pages'} that left the document, and went with ${
    count === 1 ? 'it' : 'them'
  }. If the page comes back, place ${count === 1 ? 'it' : 'them'} again.`;
}
