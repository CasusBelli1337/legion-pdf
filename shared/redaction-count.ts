/**
 * The one count of redaction marks, for every place that says a number: the
 * search result, the mark list, the button, the banner, the questions, the
 * close prompt and the report.
 *
 * A mark is what the attorney marked: one instance of a term, or one box drawn
 * by hand. An instance that wraps over two lines is drawn as two boxes and is
 * still ONE mark, so nobody has to work out why 4 instances became 5.
 */

import type { RedactionBox } from './types';

/** Which instance of a term a box covers part of; a hand-drawn box is its own. */
export function markKey(box: RedactionBox): string {
  const match = box.sourceMatch;
  if (match === undefined) return `drawn:${box.id}`;
  // Two searches both number their hits from 0; where the hit starts tells them apart.
  const start = match.quads[0];
  const at = start === undefined ? '' : `${start.x.toFixed(2)},${start.y.toFixed(2)}`;
  return `${match.page}:${match.index}:${at}:${match.text}`;
}

/** The boxes, one group per mark, in the order the marks were made. */
export function groupMarks(boxes: readonly RedactionBox[]): RedactionBox[][] {
  const groups = new Map<string, RedactionBox[]>();
  for (const box of boxes) {
    const key = markKey(box);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [box]);
    else group.push(box);
  }
  return [...groups.values()];
}

export function countMarks(boxes: readonly RedactionBox[]): number {
  return groupMarks(boxes).length;
}

/** Said when the document changed between the question and the redaction. */
export const CHANGED_SINCE_ASKED =
  'The document changed after you were asked, so nothing was redacted. Check the marks and apply them again.';
