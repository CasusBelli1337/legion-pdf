/**
 * A picture wholly under something drawn later that is certain to hide it: an
 * old signature left under a white box, a first scan left under its
 * replacement. No reader shows a pixel of it, yet its bytes travel with the
 * file, so it counts as a picture nobody sees and goes with the others.
 *
 * "Wholly under" is strict: every part of the picture that its clip lets show
 * lies under paint that is certain to hide (scrub-text-paint.ts, `Cover`),
 * several such boxes counting together. A picture only partly under one is on
 * the page for anyone to see, and is left alone without comment.
 *
 * This runs before any text is judged, so no verdict ever leans on a picture
 * that is about to go: text-recognition text over a buried picture is hidden
 * text, before the removal and after it.
 */

import { coverage } from './scrub-text-cover';
import type { Paint } from './scrub-text-paint';

function isBuried(picture: Paint, later: readonly Paint[]): boolean {
  if (picture.box === null) return false;
  const over = later.flatMap((paint) => (paint.box === null ? [] : [paint.box]));
  return coverage(picture.box, over).full;
}

/** The paints, in the same order, with every buried picture marked as one nobody sees. */
export function withBuriedPictures(paints: readonly Paint[]): Paint[] {
  // Paint that is certain to hide what is under it, in drawing order.
  const solid = paints.filter((paint) => paint.cover === 'certain' && !paint.unseen);
  return paints.map((paint) => {
    if (paint.kind !== 'image' || paint.unseen) return paint;
    const later = solid.filter((cover) => cover.seq > paint.seq);
    // Once nobody sees it, it hides nothing either.
    return isBuried(paint, later) ? { ...paint, unseen: true, cover: 'none' } : paint;
  });
}
