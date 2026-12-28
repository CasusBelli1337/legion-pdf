/**
 * How a note reads in the panel and on the page: the first lines of the text
 * without a wall of it, and where its card goes. The date is shared with the
 * exported summary (@shared/comment-order).
 */

import { countOf, digits } from '@shared/plural';
import type { CommentNote, PdfPoint } from '@shared/types';
import type { Box, PageOverlayContext } from '@renderer/components/viewer';

export function commentCount(count: number): string {
  return countOf(count, 'comment');
}

/** "12 comments", or "3 of 12 comments" while the panel's filter hides some. */
export function countLabel(shown: number, total: number): string {
  return shown === total ? commentCount(total) : `${digits(shown)} of ${commentCount(total)}`;
}

/** The first `lines` non-blank lines, cut at `chars` with an ellipsis. */
export function notePreview(text: string, lines = 2, chars = 140): string {
  const kept = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, lines)
    .join(' ');
  if (kept === '') return '(empty note)';
  return kept.length > chars ? `${kept.slice(0, chars - 1).trimEnd()}…` : kept;
}

export interface Size {
  width: number;
  height: number;
}

const GAP = 6;

/**
 * Where a box of `size` goes beside `anchor` (both in page-local CSS pixels)
 * so it stays on the page: to the right and below by default, flipped left
 * or up when that would run off the edge, and clamped as a last resort.
 */
export function placeBeside(anchor: Box, size: Size, page: Size): { left: number; top: number } {
  const right = anchor.left + anchor.width + GAP;
  const left =
    right + size.width <= page.width ? right : Math.max(0, anchor.left - GAP - size.width);
  const top =
    anchor.top + size.height <= page.height ? anchor.top : Math.max(0, page.height - size.height);
  return { left, top };
}

/** On-screen note icon side in CSS pixels, constant across zoom. */
export const NOTE_ICON_PX = 20;

/** A note's PDF point as a page-local CSS box of the icon's size. */
export function iconBoxAt(context: Pick<PageOverlayContext, 'toLocalBox'>, at: PdfPoint): Box {
  const corner = context.toLocalBox({ x: at.x, y: at.y, width: 0, height: 0 });
  return { left: corner.left, top: corner.top, width: NOTE_ICON_PX, height: NOTE_ICON_PX };
}

/** Where a comment is on its page, as page-local CSS boxes: its icon, or its marked lines. */
export function localBoxes(
  context: Pick<PageOverlayContext, 'toLocalBox'>,
  note: CommentNote
): Box[] {
  if (note.kind === 'note') return [iconBoxAt(context, note.at)];
  return note.boxes.map((box) => context.toLocalBox(box));
}

/**
 * Where a card goes for a comment on words: just below the marked lines, at
 * their left edge, so the words stay readable; above them when there is no
 * room below; kept on the page either way.
 */
export function placeBelow(anchor: Box, size: Size, page: Size): { left: number; top: number } {
  const left = Math.max(0, Math.min(anchor.left, page.width - size.width));
  const below = anchor.top + anchor.height + GAP;
  const above = anchor.top - GAP - size.height;
  const top = below + size.height <= page.height ? below : Math.max(0, above);
  return { left, top };
}

/** The smallest box around several (page-local CSS pixels). */
export function unionBox(boxes: readonly Box[]): Box {
  if (boxes.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.left + box.width));
  const bottom = Math.max(...boxes.map((box) => box.top + box.height));
  return { left, top, width: right - left, height: bottom - top };
}
