/**
 * The passages Remove hidden information could not clear, as the strip shows
 * them: grouped by what is wrong, each with its place ("Show me"), a way to
 * hand the spot to the redaction tool, and – where the text is the page's own
 * – an unticked choice to remove it all the same. Pure, so the strip can only
 * offer what main reported.
 */

import { pagesPhrase } from '@shared/page-phrase';
import { countOf } from '@shared/plural';
import type { ForcedRemoval, PassagePlace, UncheckedPassage } from '@shared/types';
import type { SpotGroup } from './document-prompt';

/** The id a group's "remove it too" tick carries in the prompt's answer. */
const ACTION = 'passages:';

/** Text that is not in the page's own drawing instructions cannot be taken out from the page. */
const NOT_REMOVABLE = new Set(['in-form', 'unreadable']);

const REMOVE_TOO = "Remove this text too – the page's picture may change slightly here";
/** Other readers hide it already; only Legion PDF's drawing of the page changes. */
const REMOVE_UNSHOWN = 'Other PDF readers will not show this, but it is in the file. Remove it?';

/** It shows, faintly: taking it out WILL change the picture, a little. */
const REMOVE_FAINT =
  'This faint text does show on the page. Remove it? The picture will change slightly here';

const ACTION_LABELS: Record<string, string> = {
  'shows-when-drawn': REMOVE_UNSHOWN,
  'faint-shows': REMOVE_FAINT,
};

function actionLabel(kind: string): string {
  return ACTION_LABELS[kind] ?? REMOVE_TOO;
}

/** Drawing settled these: they are findings to look at, not gaps in the check. */
const SETTLED_KINDS = new Set(['faint-shows']);

function lead(kind: string): string {
  return SETTLED_KINDS.has(kind) ? 'Found' : 'Could not check';
}

function byKind(passages: readonly UncheckedPassage[]): Map<string, UncheckedPassage[]> {
  const groups = new Map<string, UncheckedPassage[]>();
  for (const passage of passages) {
    groups.set(passage.kind, [...(groups.get(passage.kind) ?? []), passage]);
  }
  return groups;
}

/**
 * The passages that could not be checked, by kind, each with its place:
 * "Could not check 2 passages on pages 3 and 7: text under …". With
 * `offerRemoval` each removable group carries its unticked choice.
 */
export function uncheckedSpots(
  passages: readonly UncheckedPassage[],
  offerRemoval = false
): SpotGroup[] {
  return [...byKind(passages)].map(([kind, found]) => {
    const pages = [...new Set(found.map((passage) => passage.page))].sort((a, b) => a - b);
    const group: SpotGroup = {
      line:
        `${lead(kind)} ${countOf(found.length, 'passage')} on ` +
        `${pagesPhrase(pages)}: ${found[0]?.reason ?? ''}`,
      spots: found.map(({ page, box }) => ({ page, box })),
      redact: true,
    };
    if (!offerRemoval || NOT_REMOVABLE.has(kind)) return group;
    return { ...group, action: { id: `${ACTION}${kind}`, label: actionLabel(kind) } };
  });
}

/** The passages of every group whose "remove it too" was ticked. */
export function passagesChosen(
  passages: readonly UncheckedPassage[],
  ticked: readonly string[]
): PassagePlace[] {
  return passages
    .filter(({ kind }) => !NOT_REMOVABLE.has(kind) && ticked.includes(`${ACTION}${kind}`))
    .map(({ page, box }) => ({ page, box }));
}

/**
 * A receipt's lines without the "could not check" ones `uncheckedSpots` already
 * lists in full. A line that also names a page with no passage to show stays.
 */
export function withoutPlacedLines(
  lines: readonly string[],
  passages: readonly UncheckedPassage[]
): string[] {
  const listed = [...byKind(passages).values()].map((found) => {
    const pages = [...new Set(found.map(({ page }) => page))].sort((a, b) => a - b);
    return `${found[0]?.reason ?? ''} (${pagesPhrase(pages)})`;
  });
  return lines.filter((line) => !listed.some((text) => line.endsWith(text)));
}

/** Where the picture changed after "remove it too": the spots to look at, page by page. */
export function changedPictureSpots(forced: ForcedRemoval | undefined): SpotGroup[] {
  const pages = forced?.changedPages ?? [];
  const spots = (forced?.removed ?? []).filter((place) => pages.includes(place.page));
  if (spots.length === 0) return [];
  const many = pages.length > 1;
  return [
    {
      line: `Where the picture changed (${pagesPhrase(pages)}) – look at ${many ? 'those spots' : 'that spot'}:`,
      spots,
    },
  ];
}
