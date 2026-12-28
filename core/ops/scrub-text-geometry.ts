/**
 * Rectangle questions the hidden-text checks ask, in PDF user space. Each
 * leans the way that keeps visible text safe: "wholly outside" and "wholly
 * covered" are strict, "touches" counts a shared edge.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import type { StreamToken } from '../edit/content-lexer';
import { apply, boundsOf, type Matrix } from '../edit/matrix';
import { numbersOf } from '../edit/text-state';

/** No rotation or skew beyond quarter turns: the upright box is the shape itself. */
export function upright(matrix: Matrix): boolean {
  const [a, b, c, d] = matrix;
  const zero = (value: number): boolean => Math.abs(value) < 1e-9;
  return (zero(b) && zero(c)) || (zero(a) && zero(d));
}

/** The upright box around a rectangle once a matrix has placed it. */
export function placeBox(matrix: Matrix, box: PdfRect): PdfRect {
  const { x, y, width, height } = box;
  const corners: PdfPoint[] = [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
  ];
  return boundsOf(corners.map((corner) => apply(matrix, corner)));
}

/** The points a path operator names, as x/y pairs. */
export function pointsOf(operands: readonly StreamToken[]): PdfPoint[] {
  const numbers = numbersOf(operands);
  const points: PdfPoint[] = [];
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    points.push({ x: numbers[index] ?? 0, y: numbers[index + 1] ?? 0 });
  }
  return points;
}

export function intersect(first: PdfRect, second: PdfRect): PdfRect {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(first.x + first.width, second.x + second.width) - x),
    height: Math.max(0, Math.min(first.y + first.height, second.y + second.height) - y),
  };
}

export function union(first: PdfRect, second: PdfRect): PdfRect {
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  return {
    x,
    y,
    width: Math.max(first.x + first.width, second.x + second.width) - x,
    height: Math.max(first.y + first.height, second.y + second.height) - y,
  };
}

/** No point of `box` lies inside `area`; a shared edge is not "outside". */
export function whollyOutside(box: PdfRect, area: PdfRect): boolean {
  return (
    box.x > area.x + area.width ||
    box.x + box.width < area.x ||
    box.y > area.y + area.height ||
    box.y + box.height < area.y
  );
}

/** The two share at least a point. A null box may reach anywhere, so it touches everything. */
export function touches(first: PdfRect | null, second: PdfRect): boolean {
  return first === null || !whollyOutside(first, second);
}

/** Every point of `inner` lies inside `outer`. */
export function contains(outer: PdfRect | null, inner: PdfRect): boolean {
  if (outer === null) return false;
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** The centre of `inner` lies inside `outer`. */
export function centredIn(outer: PdfRect | null, inner: PdfRect): boolean {
  if (outer === null) return false;
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height;
}

/**
 * The strips between neighbouring values once sorted, without those thinner
 * than `thinnest` (two edges a rounding error apart are one edge). Cutting a
 * box along every edge of the boxes over it leaves pieces that each lie wholly
 * inside or wholly outside every one of them.
 */
export function stripsBetween(values: readonly number[], thinnest: number): [number, number][] {
  const sorted = [...new Set(values)].sort((first, second) => first - second);
  return sorted
    .slice(1)
    .map((high, index): [number, number] => [sorted[index] ?? high, high])
    .filter(([low, high]) => high - low >= thinnest);
}
