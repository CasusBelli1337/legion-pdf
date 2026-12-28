/**
 * Where the editor's note (the font it edits in, Ctrl+Enter / Esc) goes: in
 * clear space, never over words the attorney is reading. Above the open
 * paragraph when the band there is empty, else below it; on pleading paper
 * neither is (every line of the page is in use), so the note moves out beside
 * the page, into the grey either side of it, or, when side panels leave too
 * little grey, past the right end of the words onto the blank margin. Only
 * when there is no room anywhere does it sit above the paragraph as before.
 * Pure, so the choice is tested rather than eyeballed.
 */

import type { Box } from '@renderer/components/viewer';

/** Screen room between the note and what it stands beside. */
export const NOTE_GAP_PX = 8;

export interface NoteRoom {
  /** The open paragraph's frame, relative to the page. */
  frame: Box;
  /** The note's own size. */
  note: { width: number; height: number };
  /** The other paragraphs on the page, relative to the page. */
  others: readonly Box[];
  /** The page's size on screen. */
  page: { width: number; height: number };
  /** Clear space beside the page on each side, on screen. */
  gutter: { left: number; right: number };
}

function crosses(a: Box, b: Box): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/** Whether the note can sit at `top` beside the frame, on the page and over no other paragraph. */
function clear(room: NoteRoom, top: number): boolean {
  const band: Box = { left: room.frame.left, top, ...room.note };
  if (top < 0 || top + room.note.height > room.page.height) return false;
  return !room.others.some((other) => crosses(band, other));
}

/** The narrowest the note may wrap to beside the page before it is too cramped to read. */
const NARROWEST_PX = 160;

/** How wide the note can be in a gutter `space` wide; null when it cannot fit there. */
function widthIn(space: number, natural: number): number | null {
  const width = Math.min(natural, space - 2 * NOTE_GAP_PX);
  return width >= Math.min(natural, NARROWEST_PX) ? width : null;
}

export interface NoteSpot {
  left: number;
  top: number;
  /** Set when the note has to wrap narrower than it would on its own to fit beside the page. */
  width?: number;
}

const aboveOf = (room: NoteRoom): number => room.frame.top - NOTE_GAP_PX - room.note.height;
const belowOf = (room: NoteRoom): number => room.frame.top + room.frame.height + NOTE_GAP_PX;

/** Level with the paragraph's top, kept on the page. */
const levelOf = (room: NoteRoom): number =>
  Math.max(0, Math.min(room.frame.top, room.page.height - room.note.height));

/** Above or below the paragraph, where that band holds no other words. */
function onPage(room: NoteRoom): NoteSpot | null {
  const { left } = room.frame;
  if (clear(room, aboveOf(room))) return { left, top: aboveOf(room) };
  if (clear(room, belowOf(room))) return { left, top: belowOf(room) };
  return null;
}

/** In the grey beside the page, the right side first. */
function besidePage(room: NoteRoom): NoteSpot | null {
  const top = levelOf(room);
  const right = widthIn(room.gutter.right, room.note.width);
  if (right !== null) return { left: room.page.width + NOTE_GAP_PX, top, width: right };
  const left = widthIn(room.gutter.left, room.note.width);
  if (left !== null) return { left: -NOTE_GAP_PX - left, top, width: left };
  return null;
}

/**
 * Past the right end of every paragraph level with the note: the page's blank
 * right margin and the grey beyond it. A pleading's rule may run under it; no
 * words do. Only the right: the left margin holds the line numbers, which are
 * not paragraphs and so are not among `others`.
 */
function pastTheWords(room: NoteRoom): NoteSpot | null {
  const top = levelOf(room);
  const level = room.others.filter(
    (other) => other.top < top + room.note.height && top < other.top + other.height
  );
  const words = Math.max(
    room.frame.left + room.frame.width,
    ...level.map((other) => other.left + other.width)
  );
  const width = widthIn(room.page.width + room.gutter.right - words, room.note.width);
  return width === null ? null : { left: words + NOTE_GAP_PX, top, width };
}

/** The note's top-left corner, relative to the page. */
export function noteSpot(room: NoteRoom): NoteSpot {
  const above = aboveOf(room);
  return (
    onPage(room) ??
    besidePage(room) ??
    pastTheWords(room) ?? { left: room.frame.left, top: above >= 0 ? above : belowOf(room) }
  );
}
