/**
 * The clipping path in force, followed closely enough to answer two questions
 * honestly: "is this text clipped away entirely?" and "is this filled box cut
 * anywhere inside its own edges?".
 *
 * A clip is kept as the box nothing can show outside of, any turned
 * four-sided shapes that cut into that box (a rotated stamp's own frame), and
 * whether those are the WHOLE clip. Text wholly outside the box is clipped
 * away whatever the shape. Text inside a clip made of anything else (curves,
 * several pieces, the outlines of letters) cannot be judged, and the caller
 * says so.
 *
 * core/edit/text-state.ts follows a clip too, for placing new text. It reads
 * only `re`, so a rectangle drawn as four lines is "complex" there, and every
 * page clipped that way would land on the could-not-check list here.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import { boundsOf } from '../edit/matrix';
import { intersect, whollyOutside } from './scrub-text-geometry';
import {
  SAME,
  filledBoxes,
  fourCorners,
  isUprightRectangle,
  type PathShape,
} from './scrub-text-path';

export interface ClipArea {
  /** Nothing shows outside this; null when nothing clips. */
  bounds: PdfRect | null;
  /** Turned four-sided shapes (corners in order) that clip inside `bounds`. */
  quads: readonly (readonly PdfPoint[])[];
  /** `bounds` and `quads` are the whole clip, not some shape inside them. */
  followed: boolean;
}

export const NO_CLIP: ClipArea = { bounds: null, quads: [], followed: true };

/** The clip is exactly its upright box: a shape filling that box is cut nowhere else. */
export function isExact(clip: ClipArea): boolean {
  return clip.followed && clip.quads.length === 0;
}

/** Which way the corner at `index` turns: positive left, negative right, zero straight on. */
function turnAt(corners: readonly PdfPoint[], index: number): number {
  const count = corners.length;
  const [a, b, c] = [corners[index], corners[(index + 1) % count], corners[(index + 2) % count]];
  if (!a || !b || !c) return 0;
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/** Every corner turns the same way: the shape has no dent, so "inside" is a simple test. */
function isConvex(corners: readonly PdfPoint[]): boolean {
  const turns = corners.map((_corner, index) => turnAt(corners, index));
  return turns.every((turn) => turn > SAME) || turns.every((turn) => turn < -SAME);
}

function within(clip: ClipArea, box: PdfRect): PdfRect {
  return clip.bounds === null ? box : intersect(clip.bounds, box);
}

/** The clip once it also has to fit inside a four-cornered shape. */
export function narrowToCorners(clip: ClipArea, corners: readonly PdfPoint[]): ClipArea {
  const bounds = within(clip, boundsOf([...corners]));
  if (isUprightRectangle(corners)) return { ...clip, bounds };
  if (!isConvex(corners)) return { ...clip, bounds, followed: false };
  return { ...clip, bounds, quads: [...clip.quads, corners] };
}

/**
 * `W` (or `W*` when `evenOdd`) over the path under construction. A path of
 * several boxes that together fill exactly one box clips like that box:
 * pdf-lib's own form fields clip to a frame drawn twice.
 */
export function narrowToPath(clip: ClipArea, path: PathShape, evenOdd: boolean): ClipArea {
  // A path whose numbers could not be read is a clip this cannot follow.
  if (path.bounds === null && path.begun) return { ...clip, followed: false };
  // A clip to no path at all lets nothing through: pdf.js and MuPDF both draw nothing after it.
  if (path.bounds === null) return { ...clip, bounds: { x: 0, y: 0, width: 0, height: 0 } };
  const corners = fourCorners(path);
  if (corners !== null) return narrowToCorners(clip, corners);
  const boxes = filledBoxes(path, evenOdd);
  const [only] = boxes ?? [];
  if (boxes?.length === 1 && only !== undefined) return { ...clip, bounds: within(clip, only) };
  return { ...clip, bounds: within(clip, path.bounds), followed: false };
}

/** The part of `placed` a clip may let show; null when that could be anywhere. */
export function showing(placed: PdfRect | null, clip: ClipArea): PdfRect | null {
  if (placed === null || clip.bounds === null) return placed ?? clip.bounds;
  return intersect(placed, clip.bounds);
}

function hasNoArea(box: PdfRect): boolean {
  return box.width <= 1e-9 || box.height <= 1e-9;
}

/** Nothing of `box` can show: the clip is empty, or the box lies wholly outside it. */
export function clippedAway(box: PdfRect, clip: ClipArea): boolean {
  if (clip.bounds === null) return false;
  return hasNoArea(clip.bounds) || whollyOutside(box, clip.bounds);
}

function insideQuad(point: PdfPoint, corners: readonly PdfPoint[]): boolean {
  const sides = corners.map((corner, index) => {
    const next = corners[(index + 1) % corners.length] ?? corner;
    return (next.x - corner.x) * (point.y - corner.y) - (next.y - corner.y) * (point.x - corner.x);
  });
  return sides.every((side) => side >= -SAME) || sides.every((side) => side <= SAME);
}

/**
 * The middle of `box` shows through the clip. False also when the clip cannot
 * be followed: then nothing inside it is known to show.
 */
export function showsMiddle(box: PdfRect, clip: ClipArea): boolean {
  if (!clip.followed) return false;
  if (clip.bounds === null) return true;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const { x, y, width, height } = clip.bounds;
  const inBounds =
    middle.x >= x && middle.x <= x + width && middle.y >= y && middle.y <= y + height;
  return inBounds && clip.quads.every((quad) => insideQuad(middle, quad));
}
