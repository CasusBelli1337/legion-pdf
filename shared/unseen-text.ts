/**
 * Lining a piece of text up with the glyphs nobody can see (red team round 3,
 * R3-H2). Which glyphs those are is decided once, in main, by the rule Remove
 * hidden information uses (core/ops/scrub-text-unseen.ts). Copy and exports
 * use placed glyphs when they can tie them to the text, and span geometry
 * when uncertain. Pure arithmetic, used by every zone.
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
  /** The baseline advance and the rise of one em, including any reflection or shear. */
  axes?: { dx: number; dy: number; upX: number; upY: number };
}

/** Where the middle of each letter of a span sits, a third of the size above the baseline. */
function samplePoints(span: TextSpan): { x: number; y: number }[] {
  const count = Math.max(1, Math.min(span.characters, 64));
  const { dx, dy, upX, upY } = axesOf(span);
  return Array.from({ length: count }, (_value, index) => ({
    x: span.x + (dx * (index + 0.5)) / count + upX / 3,
    y: span.y + (dy * (index + 0.5)) / count + upY / 3,
  }));
}

function axesOf(span: TextSpan) {
  return span.axes ?? { dx: span.width, dy: 0, upX: 0, upY: span.size };
}

function extent(start: number, advance: number, rise: number) {
  return [
    start + Math.min(0, advance) + Math.min(-0.3 * rise, rise),
    start + Math.max(0, advance) + Math.max(-0.3 * rise, rise),
  ] as const;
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
  const { dx, dy, upX, upY } = axesOf(span);
  const [left, right] = extent(span.x, dx, upX);
  const [bottom, top] = extent(span.y, dy, upY);
  if (![left, right, bottom, top].every(Number.isFinite)) return true;
  return boxes.some(
    (box) => box.x < right && box.x + box.width > left && box.y < top && box.y + box.height > bottom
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
  const [a = 1, b = 0, c = 0, d = 1, x = 0, y = 0] = item.transform;
  const size = item.height > 0 ? item.height : Math.hypot(c, d);
  const along = item.width / (Math.hypot(a, b) || 1);
  const up = size / (Math.hypot(c, d) || 1);
  const axes = { dx: a * along, dy: b * along, upX: c * up, upY: d * up };
  return { x, y, width: item.width, size, characters: item.str.length, axes };
}

/**
 * Text under a pending redaction mark is neither sent nor shown again, so this errs
 * toward withholding: a piece of text that so much as touches a mark is held back
 * whole (a piece is usually a whole line, and the marked number sits inside it), and
 * so is turned text on a page with marks, whose box the straight-line test above
 * cannot place. `marks` are those on the item's own page.
 */
export function isUnderMark(
  item: Parameters<typeof itemSpan>[0],
  marks: readonly PdfRect[]
): boolean {
  if (marks.length === 0) return false;
  const [along = 1, skew = 0] = item.transform;
  return along < 0 || Math.abs(skew) > 1e-3 || spanOverlaps(itemSpan(item), marks);
}
