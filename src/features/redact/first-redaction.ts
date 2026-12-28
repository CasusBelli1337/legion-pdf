/**
 * Where a redacted copy opens: on its first redacted page, with that page's
 * highest black box on screen and some of the page above it for context.
 */

import type { PdfRect, RedactionBox } from '@shared/types';
import { pdfRectToLocalBox, toTransformMatrix } from '@renderer/components/viewer/page-geometry';

export interface FirstRedaction {
  page: number;
  /** Every box on that page. */
  rects: PdfRect[];
}

/** Share of the page's height left showing above the box. */
const CONTEXT_ABOVE = 0.2;
/** A box this near the top of the page shows with the page's top edge in view. */
const NEAR_TOP = 0.25;

export function firstRedactionIn(boxes: readonly RedactionBox[]): FirstRedaction | null {
  if (boxes.length === 0) return null;
  const page = Math.min(...boxes.map((box) => box.page));
  return { page, rects: boxes.filter((box) => box.page === page).map((box) => box.rect) };
}

/** How far into the page the view starts, for a box whose top is `share` of the way down it. */
export function offsetFor(share: number): number {
  return share <= NEAR_TOP ? 0 : Math.min(1, share) - CONTEXT_ABOVE;
}

/**
 * The same for a real page, read from the copy itself so a turned page comes
 * out right. A page that cannot be measured opens at its top.
 */
export async function offsetShowing(bytes: Uint8Array, first: FirstRedaction): Promise<number> {
  try {
    const { loadDocument } = await import('@renderer/lib/pdfjs');
    const document = await loadDocument(bytes);
    try {
      const view = (await document.getPage(first.page)).getViewport({ scale: 1 });
      const transform = toTransformMatrix(view.transform);
      const tops = first.rects.map((rect) => pdfRectToLocalBox(transform, rect).top);
      return offsetFor(Math.max(0, Math.min(...tops)) / view.height);
    } finally {
      await document.loadingTask.destroy();
    }
  } catch {
    return 0;
  }
}
