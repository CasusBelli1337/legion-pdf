// #seam:page-moves
/**
 * Where each page went. Anything pinned to a page NUMBER while it waits to be
 * applied (a redaction mark above all) is only right for as long as that number
 * still names the same page. A page operation therefore says where every old
 * page landed, and whoever holds page-pinned state follows it.
 *
 * Why this exists: a redaction box drawn on page 2 stayed "page 2" after page 1
 * was deleted, so applying it destroyed the wrong page and left the secret
 * readable (live QA, 2026-12-27).
 */

import type { PageMap } from '@shared/types';

function identity(pageCount: number): number[] {
  return Array.from({ length: pageCount }, (_unused, index) => index + 1);
}

/** `pages` are the 1-based pages removed (deleted, or extracted out of the source). */
export function removedPagesMap(pageCount: number, pages: readonly number[]): PageMap {
  const gone = new Set(pages);
  let next = 0;
  return identity(pageCount).map((page) => (gone.has(page) ? null : (next += 1)));
}

/** `count` new pages now start at 1-based `atPage`; everything from there on moves down. */
export function insertedPagesMap(pageCount: number, atPage: number, count: number): PageMap {
  return identity(pageCount).map((page) => (page >= atPage ? page + count : page));
}

/** `order[i]` is the old page that now stands at position i + 1 (a full permutation). */
export function reorderedPagesMap(order: readonly number[]): PageMap {
  const map: PageMap = order.map(() => null);
  order.forEach((oldPage, index) => {
    if (oldPage >= 1 && oldPage <= order.length) map[oldPage - 1] = index + 1;
  });
  return map;
}

/**
 * The same move run backwards, for Undo: where each page of the document AFTER
 * the change stood before it. A page the change added maps to null.
 */
export function invertPageMap(map: PageMap, pagesAfter: number): PageMap {
  const inverse: PageMap = Array.from({ length: pagesAfter }, () => null);
  map.forEach((newPage, index) => {
    if (newPage !== null && newPage >= 1 && newPage <= pagesAfter) inverse[newPage - 1] = index + 1;
  });
  return inverse;
}

/** A map that moves nothing needs no announcement. */
export function movesNothing(map: PageMap): boolean {
  return map.every((newPage, index) => newPage === index + 1);
}
