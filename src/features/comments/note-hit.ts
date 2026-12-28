/**
 * Which comment on words a click landed on. The highlight itself is drawn by
 * pdf.js from the annotation's appearance; nothing sits over it to catch the
 * click (that would stop a drag-select starting on highlighted words), so a
 * click on the page is tested against the comments' line boxes instead.
 */

import type { CommentNote, PdfPoint, PdfRect } from '@shared/types';

/** A point counts as on a line when within this many points of its box. */
const SLACK = 1;

function inside(box: PdfRect, point: PdfPoint): boolean {
  return (
    point.x >= box.x - SLACK &&
    point.x <= box.x + box.width + SLACK &&
    point.y >= box.y - SLACK &&
    point.y <= box.y + box.height + SLACK
  );
}

/** The comment on words under `point` on `page`; the last drawn wins, as on screen. */
export function wordsCommentAt(
  notes: readonly CommentNote[],
  page: number,
  point: PdfPoint
): CommentNote | null {
  let hit: CommentNote | null = null;
  for (const note of notes) {
    if (note.page !== page || note.kind !== 'text-markup') continue;
    if (note.boxes.some((box) => inside(box, point))) hit = note;
  }
  return hit;
}
