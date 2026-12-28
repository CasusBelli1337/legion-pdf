/**
 * Lining a piece of text up with the glyphs nobody can see (red team round 3,
 * R3-H2). Which glyphs those are is decided once, in main, by the rule Remove
 * hidden information uses (core/ops/scrub-text-unseen.ts); exports and Copy
 * leave out a piece of text when most of it lies on them, so text that merely
 * touches an unseen glyph stays. Pure arithmetic, used by every zone.
 */

import type { PdfRect } from './types';

/** One page's unseen glyphs, as main reports them (`ops:unseenText`). */
export interface UnseenPage {
  /** 1-based. */
  page: number;
  /** Upright glyph boxes, PDF user space. */
  boxes: PdfRect[];
  /** The page could not be judged: nothing on it is treated as unseen. */
  unreadable: boolean;
  /** Glyphs the rule could not judge either way (named, never left out). */
  doubtful: PdfRect[];
}

/** A piece of text, laid out along its baseline, PDF user space. */
export interface TextSpan {
  x: number;
  y: number;
  width: number;
  size: number;
  characters: number;
}

/** Where the middle of each letter of a span sits, a third of the size above the baseline. */
function samplePoints(span: TextSpan): { x: number; y: number }[] {
  const count = Math.max(1, Math.min(span.characters, 64));
  const y = span.y + span.size / 3;
  return Array.from({ length: count }, (_value, index) => ({
    x: span.x + (span.width * (index + 0.5)) / count,
    y,
  }));
}

function inside(point: { x: number; y: number }, box: PdfRect): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  );
}

/** True when most of the span lies on glyphs nobody can see. */
export function spanIsUnseen(span: TextSpan, unseen: readonly PdfRect[]): boolean {
  if (unseen.length === 0 || span.characters === 0) return false;
  const points = samplePoints(span);
  const hidden = points.filter((point) => unseen.some((box) => inside(point, box))).length;
  return hidden * 2 > points.length;
}

/**
 * True when the span's own box and one of the boxes share any area at all.
 * This is the test for text that must NOT leave the computer (a pending
 * redaction mark): a mark usually covers one number inside a longer line, and
 * the line is one span, so "most of the span" lets the marked number through
 * (live QA, 2026-12-27). Any overlap withholds the whole span.
 */
export function spanOverlaps(span: TextSpan, boxes: readonly PdfRect[]): boolean {
  if (boxes.length === 0 || span.characters === 0) return false;
  // From below the baseline (descenders) to the top of the tallest letters.
  const bottom = span.y - span.size * 0.3;
  const top = span.y + span.size;
  const right = span.x + span.width;
  return boxes.some(
    (box) =>
      box.x < right && box.x + box.width > span.x && box.y < top && box.y + box.height > bottom
  );
}

/** True when any part of the span lies on one of the boxes (a passage in doubt). */
export function spanTouches(span: TextSpan, boxes: readonly PdfRect[]): boolean {
  if (boxes.length === 0 || span.characters === 0) return false;
  return samplePoints(span).some((point) => boxes.some((box) => inside(point, box)));
}

/** A pdf.js text item ([a, b, c, d, x, y] in PDF user space) as a span. */
export function itemSpan(item: {
  str: string;
  transform: readonly number[];
  width: number;
  height: number;
}): TextSpan {
  const [, , c = 0, d = 1, x = 0, y = 0] = item.transform;
  const size = item.height > 0 ? item.height : Math.hypot(c, d);
  return { x, y, width: item.width, size, characters: item.str.length };
}
