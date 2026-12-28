/**
 * Where each Edit outline is drawn, on screen: the paragraph's box with a few
 * pixels of room around the words, but never into a neighbour's room.
 *
 * Two outlines that touched or crossed looked like one muddled box, and the
 * attorney could not tell which paragraph a click would open. Single-spaced
 * lines of two different paragraphs sit closer than a font's own box is tall
 * (a 12pt line on a 12pt grid), so even the bare boxes overlap a little; and
 * the room added around every box made neighbours in a caption's columns
 * cross. Facing sides therefore meet halfway between the two paragraphs, a
 * small gap apart, and the room shrinks to fit.
 */

import type { Box } from '@renderer/components/viewer';

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Axis = 'x' | 'y';

const edgesOf = (box: Box): Edges => ({
  left: box.left,
  top: box.top,
  right: box.left + box.width,
  bottom: box.top + box.height,
});

/** How far two boxes share an axis: positive when they overlap along it, negative when apart. */
function shared(a: Edges, b: Edges, axis: Axis): number {
  return axis === 'x'
    ? Math.min(a.right, b.right) - Math.max(a.left, b.left)
    : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
}

function contains(outer: Edges, inner: Edges): boolean {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom
  );
}

/**
 * The axis to part two boxes along: the one they are apart on, or overlap least
 * on. Boxes that are apart on both are parted where they are further apart.
 */
function partingAxis(a: Edges, b: Edges): Axis {
  const x = shared(a, b, 'x');
  const y = shared(a, b, 'y');
  if (x > 0 && y > 0) return x < y ? 'x' : 'y';
  if (x <= 0 && y <= 0) return x < y ? 'x' : 'y';
  return x <= 0 ? 'x' : 'y';
}

/** Moves the facing sides of two padded boxes back to a line halfway between the bare ones. */
function part(drawn: Edges[], bare: readonly Edges[], i: number, j: number, gap: number): void {
  const [a, b, da, db] = [bare[i], bare[j], drawn[i], drawn[j]];
  if (a === undefined || b === undefined || da === undefined || db === undefined) return;
  if (contains(a, b) || contains(b, a)) return;
  const axis = partingAxis(a, b);
  const [near, far, dNear, dFar] = (axis === 'x' ? a.left <= b.left : a.top <= b.top)
    ? [a, b, da, db]
    : [b, a, db, da];
  if (axis === 'x') {
    const middle = (near.right + far.left) / 2;
    dNear.right = Math.min(dNear.right, middle - gap / 2);
    dFar.left = Math.max(dFar.left, middle + gap / 2);
  } else {
    const middle = (near.bottom + far.top) / 2;
    dNear.bottom = Math.min(dNear.bottom, middle - gap / 2);
    dFar.top = Math.max(dFar.top, middle + gap / 2);
  }
}

const touching = (a: Edges, b: Edges, gap: number): boolean =>
  shared(a, b, 'x') > -gap && shared(a, b, 'y') > -gap;

/** The boxes to draw, in the same order: each grown by up to `pad`, none crossing another. */
export function spaceOutlines(boxes: readonly Box[], pad: number, gap: number): Box[] {
  const bare = boxes.map(edgesOf);
  const drawn = bare.map((edges) => ({
    left: edges.left - pad,
    top: edges.top - pad,
    right: edges.right + pad,
    bottom: edges.bottom + pad,
  }));
  for (let i = 0; i < drawn.length; i += 1) {
    for (let j = i + 1; j < drawn.length; j += 1) {
      const [di, dj] = [drawn[i], drawn[j]];
      if (di !== undefined && dj !== undefined && touching(di, dj, gap))
        part(drawn, bare, i, j, gap);
    }
  }
  return drawn.map((edges) => ({
    left: edges.left,
    top: edges.top,
    width: Math.max(0, edges.right - edges.left),
    height: Math.max(0, edges.bottom - edges.top),
  }));
}
