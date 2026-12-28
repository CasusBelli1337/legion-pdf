/**
 * What the receipt says about how a removal of hidden text and pictures was
 * proved. It promises exactly what was measured and no more:
 *
 *   - "identical" only when no pixel of any changed page differed at all;
 *   - "no visible difference" with the largest difference named, when some
 *     pixel differed by no more than the threshold a reader cannot see;
 *   - a page whose picture changed is said to have been put back, by number;
 *   - when no page could be drawn, that is said, and nothing is claimed.
 *
 * The proof is of Legion PDF's own drawing of the page. Another PDF reader can
 * draw a page differently; docs/references/render-test.md lists where.
 */

import { pagesPhrase } from '@shared/page-phrase';
import { countOf } from '@shared/plural';
import { PRODUCT_NAME } from '@shared/product';
import { UNSEEABLE_LEVELS } from './scrub-render-pixels';
import { PROOF_DPI } from './scrub-render-port';
import type { RemovalOutcome } from './scrub-text-clean';

const SPECKS =
  ' Text of 1 point or smaller was removed as unreadable; the spot it stood on is the one place ' +
  'left out of the comparison.';

function provedSentence(pages: number, largest: number, specks: boolean): string {
  const drawn =
    pages === 1
      ? 'The changed page was drawn before and after the removal'
      : `Each of the ${countOf(pages, 'changed page')} was drawn before and after the removal`;
  const how = `at ${PROOF_DPI} dots per inch, with its comments and without`;
  const result =
    largest === 0
      ? `the pictures are identical, so nothing ${PRODUCT_NAME} shows on a page was taken out`
      : `no difference a reader could see (at most ${largest} of 255 brightness levels in any ` +
        `one dot; ${UNSEEABLE_LEVELS} is the limit)`;
  return `${drawn}, ${how}: ${result}.${specks ? SPECKS : ''}`;
}

function putBackLine(pages: readonly number[]): string {
  const where = pagesPhrase(pages);
  const many = pages.length > 1;
  return (
    `Taking the hidden items out of ${where} changed how ${many ? 'those pages look' : 'that page looks'}, ` +
    `so ${many ? 'they were' : 'it was'} put back exactly as ${many ? 'they were' : 'it was'} – ` +
    `look at ${many ? 'them' : 'it'} before the file goes out.`
  );
}

/** The receipt's sentences for one removal: what was proved, and what was put back. */
export function proofLines(
  outcome: RemovalOutcome,
  couldDraw: boolean
): { unchecked: string[]; proof: string | null } {
  const touched = outcome.changed.length + outcome.putBack.length;
  if (touched === 0) return { unchecked: [], proof: null };
  if (!couldDraw || outcome.proof === null) {
    const line = 'The changed pages could not be drawn to double-check the removal.';
    return { unchecked: [line], proof: null };
  }
  const unchecked = outcome.putBack.length > 0 ? [putBackLine(outcome.putBack)] : [];
  const proved = outcome.proof.proved.length;
  return {
    unchecked,
    proof: proved > 0 ? provedSentence(proved, outcome.proof.largest, outcome.proof.specks) : null,
  };
}
