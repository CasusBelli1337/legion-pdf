/**
 * A mark on the part of a page that is cropped away. Search finds the words
 * there, so Mark all can make one, and the attorney cannot see it. A box there
 * covers nothing in the picture of the page.
 *
 * The whole run is refused, not just that mark: a copy that came back "verified"
 * with a marked term left in it is what this program must never hand over, and
 * leaving a mark out quietly is how that happens. The words said here name the
 * page and the tool that does take such text out.
 */

import type { PdfRect, RedactionBox } from '@shared/types';
import { countOf } from '@shared/plural';
import { pagesPhrase } from '@shared/page-phrase';
import type { VisibleFrame } from '../page-frame';
import { RedactionGeometryError } from './types';

function meets(mark: PdfRect, shown: PdfRect): boolean {
  return (
    mark.x < shown.x + shown.width &&
    shown.x < mark.x + mark.width &&
    mark.y < shown.y + shown.height &&
    shown.y < mark.y + mark.height
  );
}

export function refuseOutOfView(
  boxes: readonly RedactionBox[],
  frames: readonly (VisibleFrame | null)[]
): void {
  const unseen = boxes.filter(({ page, rect }) => {
    const frame = frames[page - 1];
    return frame !== null && frame !== undefined && !meets(rect, frame.crop);
  });
  if (unseen.length === 0) return;
  const pages = [...new Set(unseen.map(({ page }) => page))].sort((a, b) => a - b);
  const terms = [...new Set(unseen.flatMap(({ sourceMatch }) => sourceMatch?.text ?? []))];
  const about = terms.length === 0 ? '' : ` (for ${terms.map((term) => `"${term}"`).join(', ')})`;
  const one = unseen.length === 1;
  throw new RedactionGeometryError(
    `The redaction was NOT applied: ${countOf(unseen.length, 'mark')}${about} on ` +
      `${pagesPhrase(pages)} ${one ? 'is' : 'are'} on text outside the visible page, where a ` +
      `black box covers nothing. The original document was not changed. Delete ${
        one ? 'that mark' : 'those marks'
      } in the Redact panel and apply the rest, then use Remove hidden information, which ` +
      'takes out text outside the visible page.'
  );
}
