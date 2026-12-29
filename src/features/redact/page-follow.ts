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
 * because a mark that MIGHT be on the wrong page must never reach Apply. A mark on
 * a page whose content was rewritten, or over a form answer that was, goes too.
 */

import type { PageNews, RedactionBox, Rewritten } from '@shared/types';
import { countOf } from '@shared/plural';
import { countMarks } from '@shared/redaction-count';
import { isRewritten } from '@shared/rewritten';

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

/** Said when the pages under some marks were rewritten where they stand. */
export function changedNote(count: number): string {
  const many = count !== 1;
  return `The page changed after you marked it, so ${marksPhrase(count)} on it ${
    many ? 'were' : 'was'
  } removed. Nothing has been redacted. Mark the text again.`;
}

/** A mark was made on what the page said then: an edit can put other words under it. */
function withoutChanged(marks: readonly RedactionBox[], changed: Rewritten): FollowedMarks {
  const isGone = ({ page, rect }: RedactionBox): boolean => isRewritten(changed, page, rect);
  const gone = marks.filter(isGone);
  return {
    marks: marks.filter((mark) => !isGone(mark)),
    note: gone.length === 0 ? null : changedNote(countMarks(gone)),
  };
}

export function followMarks(marks: readonly RedactionBox[], move: PageNews): FollowedMarks {
  if (marks.length === 0) return { marks: [], note: null };
  if ('changed' in move) return withoutChanged(marks, move.changed);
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
