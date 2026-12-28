/**
 * What the receipt says after "Remove this text too". Three outcomes are told
 * apart and none is dressed as another: the picture is identical; the picture
 * changed on a named page; the page could not be drawn, so it is not known.
 * A passage that could not be taken out is said to still be in the file.
 */

import { pagesPhrase } from '@shared/page-phrase';
import { countOf } from '@shared/plural';
import type { ForcedRemoval } from '@shared/types';
import type { ForcedOutcome } from './scrub-text-force';

function pagesOf(places: readonly { page: number }[]): number[] {
  return [...new Set(places.map((place) => place.page))].sort((a, b) => a - b);
}

function identicalLine(pages: readonly number[]): string {
  const many = pages.length > 1;
  return (
    `Where that text was taken out, ${pagesPhrase(pages)} ${many ? 'were' : 'was'} drawn before ` +
    `and after: the ${many ? 'pictures are' : 'picture is'} identical.`
  );
}

function changedLine(pages: readonly number[]): string {
  const many = pages.length > 1;
  return (
    `The picture changed on ${pagesPhrase(pages)} where that text was taken out – look at ` +
    `${many ? 'those pages' : 'that page'}. Undo puts it back.`
  );
}

function undrawnLine(pages: readonly number[]): string {
  return (
    `${pagesPhrase(pages)[0]?.toUpperCase() ?? ''}${pagesPhrase(pages).slice(1)} could not be drawn ` +
    `after that text was taken out, so whether the picture changed is not known – look at ` +
    `${pages.length > 1 ? 'those pages' : 'that page'}.`
  );
}

function leftLine(places: readonly { page: number }[]): string {
  const one = places.length === 1;
  return (
    `${countOf(places.length, 'passage')} on ${pagesPhrase(pagesOf(places))} could not be taken out ` +
    `(${one ? 'it is' : 'they are'} not in the page's own drawing instructions) – ` +
    `${one ? 'it is' : 'they are'} still in the file. Use Redact this spot.`
  );
}

/** The "Removed:" line and the sentences that say what the drawing showed. */
export function forcedLines(outcome: ForcedOutcome): { cleared: string[]; reported: string[] } {
  const cleared =
    outcome.removed.length === 0
      ? []
      : [
          `Text that could not be checked, at your request ` +
            `(${countOf(outcome.removed.length, 'passage')} on ${pagesPhrase(pagesOf(outcome.removed))})`,
        ];
  const reported = [
    ...(outcome.identical.length > 0 ? [identicalLine(outcome.identical)] : []),
    ...(outcome.changed.length > 0 ? [changedLine(outcome.changed)] : []),
    ...(outcome.undrawn.length > 0 ? [undrawnLine(outcome.undrawn)] : []),
    ...(outcome.left.length > 0 ? [leftLine(outcome.left)] : []),
  ];
  return { cleared, reported };
}

/** The same outcome as data, for "Show me" on the pages whose picture changed. */
export function forcedRemovalOf(outcome: ForcedOutcome): ForcedRemoval {
  return {
    removed: outcome.removed,
    left: outcome.left,
    identicalPages: outcome.identical,
    changedPages: outcome.changed,
    undrawnPages: outcome.undrawn,
  };
}
