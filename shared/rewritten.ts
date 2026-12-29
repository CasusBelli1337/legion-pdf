// #seam:page-moves
import type { PdfRect, Rewritten } from './types';

/** Boxes that only touch count: letters can reach the edge of theirs. */
function meets(a: PdfRect, b: PdfRect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

/**
 * True when a change rewrote what is under `rect`. Asked by the window, to clear a
 * redaction mark, and by the main process, to refuse one that was not cleared.
 */
export function isRewritten(rewritten: Rewritten, page: number, rect: PdfRect): boolean {
  if (rewritten === 'all') return true;
  return rewritten.some((each) =>
    typeof each === 'number' ? each === page : each.page === page && meets(each.rect, rect)
  );
}
