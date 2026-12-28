/**
 * The path a page is building, followed only as far as it stays simple: runs
 * of straight lines, each of which may turn out to be an upright rectangle.
 *
 * That is enough to know EXACTLY what a careless "redaction" or a coloured
 * page background covers, and what a rectangular clip lets through, whether
 * the writer spelled the rectangle `re` or as four lines (InDesign and the
 * Windows print driver write lines). A table's rules often come as several
 * thin rectangles in one path; reading them one by one keeps the text between
 * them from looking covered by the box around them all.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import { boundsOf } from '../edit/matrix';
import { stripsBetween, union } from './scrub-text-geometry';

export interface PathShape {
  bounds: PdfRect | null;
  /** Each run of straight lines, in order, while the path holds nothing else. */
  runs: PdfPoint[][];
  /** Straight lines only, and few enough runs to reason about. */
  straight: boolean;
  /** A path instruction was met, whether or not its numbers could be read. */
  begun: boolean;
}

/** A path with more pieces than this is a drawing, not a box or a table rule. */
const MAX_RUNS = 16;

export function emptyPath(): PathShape {
  return { bounds: null, runs: [], straight: true, begun: false };
}

function extend(path: PathShape, points: readonly PdfPoint[]): void {
  path.begun = true;
  if (points.length === 0) return;
  const placed = boundsOf([...points]);
  path.bounds = path.bounds === null ? placed : union(path.bounds, placed);
}

/** `m` or `re`: a new run starting with these points. */
export function startSubpath(path: PathShape, points: readonly PdfPoint[]): void {
  if (path.runs.length >= MAX_RUNS) path.straight = false;
  if (path.straight) path.runs.push([...points]);
  extend(path, points);
}

export function lineTo(path: PathShape, points: readonly PdfPoint[]): void {
  if (path.straight) {
    const run = path.runs.at(-1);
    if (run === undefined) path.runs.push([...points]);
    else run.push(...points);
  }
  extend(path, points);
}

/** `h`: the run in hand goes back to where it started (once, however often it is said). */
export function closeSubpath(path: PathShape): void {
  const run = path.runs.at(-1);
  const [first, last] = [run?.[0], run?.at(-1)];
  if (!path.straight || run === undefined || first === undefined || last === undefined) return;
  const back = Math.abs(first.x - last.x) < SAME && Math.abs(first.y - last.y) < SAME;
  if (run.length > 1 && !back) run.push({ ...first });
}

/** A curve's control points bound it, but its shape is not followed. */
export function curveTo(path: PathShape, points: readonly PdfPoint[]): void {
  path.straight = false;
  extend(path, points);
}

export const SAME = 1e-6;

function alike(first: number, second: number): boolean {
  return Math.abs(first - second) < SAME;
}

/** Twice the area a run encloses; its sign is the way the run goes round. */
function turning(run: readonly PdfPoint[]): number {
  return run.reduce((total, point, index) => {
    const next = run[(index + 1) % run.length] ?? point;
    return total + point.x * next.y - next.x * point.y;
  }, 0);
}

/** A run with the point that only comes back to its start dropped. */
function cornersOf(run: readonly PdfPoint[]): PdfPoint[] {
  const corners = [...run];
  const [first, last] = [corners[0], corners.at(-1)];
  if (corners.length > 1 && first && last && alike(first.x, last.x) && alike(first.y, last.y)) {
    corners.pop();
  }
  return corners;
}

export function isUprightRectangle(corners: readonly PdfPoint[]): boolean {
  if (corners.length !== 4) return false;
  const sides = corners.map((corner, index) => {
    const next = corners[(index + 1) % 4] ?? corner;
    if (alike(corner.y, next.y)) return 'flat';
    return alike(corner.x, next.x) ? 'upright' : 'slanted';
  });
  return sides.every((side, index) => side !== 'slanted' && side !== sides[(index + 1) % 4]);
}

/**
 * The runs that enclose anything, as corners; null when the path is not
 * straight lines only. A stray `m` and a line back and forth enclose nothing.
 */
function enclosingRuns(path: PathShape): PdfPoint[][] | null {
  if (!path.straight) return null;
  return path.runs.map(cornersOf).filter((run) => run.length >= 3);
}

/** The path's four corners when it is exactly one four-sided run; null for any other shape. */
export function fourCorners(path: PathShape): PdfPoint[] | null {
  const runs = enclosingRuns(path);
  const [only] = runs ?? [];
  return runs?.length === 1 && only?.length === 4 ? only : null;
}

interface Box {
  left: number;
  bottom: number;
  right: number;
  top: number;
  /** +1 or -1 by the way round it was drawn: boxes drawn opposite ways cancel where they overlap. */
  turn: number;
}

function boxOf(run: readonly PdfPoint[]): Box {
  const { x, y, width, height } = boundsOf([...run]);
  return { left: x, bottom: y, right: x + width, top: y + height, turn: turning(run) < 0 ? -1 : 1 };
}

/** Whether a fill paints the point, by the rule it was filled with. */
function isFilled(boxes: readonly Box[], x: number, y: number, evenOdd: boolean): boolean {
  const over = boxes.filter(
    (box) => x > box.left && x < box.right && y > box.bottom && y < box.top
  );
  if (evenOdd) return over.length % 2 === 1;
  return over.reduce((total, box) => total + box.turn, 0) !== 0;
}

/** Neighbouring spans along a row joined up, so a plain box comes back as one piece. */
function joined(spans: readonly [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [low, high] of spans) {
    const last = out.at(-1);
    if (last !== undefined && Math.abs(last[1] - low) <= SAME) last[1] = high;
    else out.push([low, high]);
  }
  return out;
}

interface Row {
  bottom: number;
  top: number;
  spans: [number, number][];
}

function sameSpans(first: Row, second: Row): boolean {
  return (
    first.spans.length === second.spans.length &&
    first.spans.every((span, index) => {
      const other = second.spans[index];
      return (
        other !== undefined &&
        Math.abs(span[0] - other[0]) <= SAME &&
        Math.abs(span[1] - other[1]) <= SAME
      );
    })
  );
}

/** Rows filled over the same spans, one above the other, joined up as well. */
function stacked(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    const continues =
      last !== undefined && Math.abs(last.top - row.bottom) <= SAME && sameSpans(last, row);
    if (continues) last.top = row.top;
    else out.push({ ...row });
  }
  return out;
}

/**
 * The upright rectangles a fill of this path covers for certain, none of them
 * overlapping; null when the path is anything but upright rectangles. The
 * page is cut along every edge of every rectangle, and each piece is filled
 * or not by the fill rule: where two overlap they add up under the nonzero
 * rule if drawn the same way round and cancel if not, and always cancel under
 * the even-odd rule. That is what makes a frame a frame.
 */
export function filledBoxes(path: PathShape, evenOdd: boolean): PdfRect[] | null {
  const runs = enclosingRuns(path);
  if (runs === null || runs.length === 0 || !runs.every(isUprightRectangle)) return null;
  const boxes = runs.map(boxOf);
  const columns = stripsBetween(
    boxes.flatMap((box) => [box.left, box.right]),
    SAME
  );
  const rows = stripsBetween(
    boxes.flatMap((box) => [box.bottom, box.top]),
    SAME
  ).map(([bottom, top]): Row => {
    const y = (bottom + top) / 2;
    const filled = columns.filter(([left, right]) =>
      isFilled(boxes, (left + right) / 2, y, evenOdd)
    );
    return { bottom, top, spans: joined(filled) };
  });
  return stacked(rows).flatMap(({ bottom, top, spans }) =>
    spans.map(([left, right]) => ({
      x: left,
      y: bottom,
      width: right - left,
      height: top - bottom,
    }))
  );
}
