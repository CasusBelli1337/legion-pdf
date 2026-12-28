// #seam:page-moves
import { movesNothing } from '@core/ops/page-map';
import type { PageMap, PageMove } from '@shared/types';

/**
 * What a change did to the page numbers, or null when it moved nothing. A
 * change that altered the page count without declaring a map is `unknown`:
 * the safe reading, and the reason a new page operation that forgets to declare
 * one cannot silently strand a redaction mark on the wrong page. A declared map
 * that does not fit the document it describes is treated the same way.
 */
export function moveAcross(
  pageMap: PageMap | undefined,
  pagesBefore: number,
  pagesAfter: number
): PageMove | null {
  if (pageMap === undefined) return pagesBefore === pagesAfter ? null : { unknown: true };
  const landed = pageMap.filter((page): page is number => page !== null);
  const fits =
    pageMap.length === pagesBefore &&
    new Set(landed).size === landed.length &&
    landed.every((page) => Number.isInteger(page) && page >= 1 && page <= pagesAfter);
  if (!fits) return { unknown: true };
  return movesNothing(pageMap) ? null : { map: pageMap };
}
