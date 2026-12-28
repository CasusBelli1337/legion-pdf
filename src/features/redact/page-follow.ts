// #seam:page-moves
/**
 * Redaction marks follow their pages. A mark is pinned to a page number, and a
 * page number only names the same page until something deletes, inserts or
 * reorders pages. Applying a mark that stayed behind destroys the wrong page
 * and leaves the secret readable, with a report that says it is gone (found in
 * live QA, 2026-12-27).
 *
 * So: a mark moves with its page; a mark whose page was removed goes with it;
 * and when the pages changed in a way nobody declared, every mark is dropped,
 * because a mark that MIGHT be on the wrong page must never reach Apply.
 */

import type { PageMove, RedactionBox } from '@shared/types';
import { countOf } from '@shared/plural';
import { countMarks } from '@shared/redaction-count';

export interface FollowedMarks {
  marks: RedactionBox[];
  /** What the attorney is told, or null when every mark simply moved with its page. */
  note: string | null;
}

function moved(mark: RedactionBox, page: number): RedactionBox {
  if (page === mark.page) return mark;
  const sourceMatch = mark.sourceMatch;
  return {
    ...mark,
    page,
    ...(sourceMatch === undefined ? {} : { sourceMatch: { ...sourceMatch, page } }),
  };
}

const marksPhrase = (count: number): string => countOf(count, 'redaction mark');

/** Said when the pages changed and the marks could not be carried across. */
export function unfollowedNote(count: number): string {
  return `The pages of this document changed in a way Legion PDF could not follow, so ${
    count === 1 ? 'your redaction mark was' : `your ${marksPhrase(count)} were`
  } removed. Nothing has been redacted. Mark the text again.`;
}

/** Said when marks sat on pages that are no longer in the document. */
export function removedWithPagesNote(count: number): string {
  return `${marksPhrase(count)} ${
    count === 1 ? 'was on a page' : 'were on pages'
  } that left the document, and went with ${
    count === 1 ? 'it' : 'them'
  }. If the page comes back, mark it again.`;
}

export function followMarks(marks: readonly RedactionBox[], move: PageMove): FollowedMarks {
  if (marks.length === 0) return { marks: [], note: null };
  if ('unknown' in move) return { marks: [], note: unfollowedNote(countMarks(marks)) };
  const kept: RedactionBox[] = [];
  const gone: RedactionBox[] = [];
  for (const mark of marks) {
    const page = move.map[mark.page - 1];
    // `undefined` is a page the map does not cover: treated as gone, never guessed at.
    if (page === null || page === undefined) gone.push(mark);
    else kept.push(moved(mark, page));
  }
  return { marks: kept, note: gone.length === 0 ? null : removedWithPagesNote(countMarks(gone)) };
}
