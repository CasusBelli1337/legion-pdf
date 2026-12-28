/** What a placed signature looks like on the page: its picture, and the box it is drawn in. */

import type { Box, PageOverlayContext } from '@renderer/components/viewer';
import { fileUrl } from './file-url';
import type { LivePlacement } from './placement-store';

export function sourceOf(placement: LivePlacement): string {
  return placement.signature.dataUrl ?? fileUrl(placement.signature.filePath);
}

/** Where a placement is drawn, in page pixels. */
export function placedBoxOf(placement: LivePlacement, context: PageOverlayContext): Box {
  const anchor = context.toLocalBox({ x: placement.at.x, y: placement.at.y, width: 0, height: 0 });
  const height = placement.heightPt * context.scale;
  const width = placement.widthPt * context.scale;
  return { left: anchor.left, top: anchor.top - height, width, height };
}
