/**
 * The selection lane's classification, keyed for the extractor. Roles are the
 * same words on both sides, a watermark included: the exports leave it out of
 * the page's text and say so.
 */

import type { LayoutTextRole } from '@shared/types';
import type { PageClassification } from '@renderer/features/select-copy';

export function rolesOf(classification: PageClassification): Map<number, LayoutTextRole> {
  return new Map(classification.items.map(({ itemIndex, role }) => [itemIndex, role]));
}

/**
 * The page number the Word export numbers its footer from. A transcript's
 * number at the TOP of the page is read for record cites only: the export was
 * built on the foot's number, and a header number is left to it as header text.
 */
export function footNumberOf(classification: PageClassification): number | null {
  return classification.printedNumberBand === 'top' ? null : classification.printedPageNumber;
}
