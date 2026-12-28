/**
 * What the render test needs from whoever can draw a page. core/ has no
 * canvas: the app hands in the renderer's pdf.js through the raster bridge
 * (electron/services/hidden-render.ts) and the tests hand in pdf.js on a Node
 * canvas (scrub-render.testkit.ts). Either way it is the one renderer the app
 * has, so "visible" here means "visible in Legion PDF's own drawing of the
 * page" – docs/references/render-test.md says where that can differ from
 * another reader's.
 */

import { STOPPED_NOTHING_CHANGED } from '@shared/progress';
import type { PagePicture } from './scrub-render-pixels';

/** With the page's comments, stamps and form fields drawn, or the page's own content alone. */
export type DrawnWith = 'none' | 'all';

/**
 * Which layers are drawn: those the screen shows, or those that print. A file
 * can switch a layer off for viewing and on for printing, so a removal is only
 * proved when BOTH pictures are unchanged.
 */
export type DrawnFor = 'screen' | 'print';

/** One file, opened for drawing. Always closed, however the test ends. */
export interface DrawnFile {
  /** A picture of one page (1-based) at `dpi`. Throws rather than hand back an empty one. */
  picture(
    page: number,
    dpi: number,
    annotations: DrawnWith,
    layers?: DrawnFor
  ): Promise<PagePicture>;
  close(): Promise<void>;
}

export interface RenderPort {
  open(bytes: Uint8Array): Promise<DrawnFile>;
}

/** The test was stopped by the person waiting for it. Nothing was changed. */
export class RenderCancelledError extends Error {
  override name = 'RenderCancelledError';
  constructor() {
    super(STOPPED_NOTHING_CHANGED);
  }
}

/** Where a long check is: "Checking page 12 of 65 by drawing it". */
export type RenderProgress = (current: number, total: number, phase: string) => void;

export interface RenderRun {
  port: RenderPort;
  onProgress?: RenderProgress;
  /** Aborted when the person presses Cancel; checked between pages. */
  signal?: AbortSignal;
}

export function throwIfCancelled(run: RenderRun): void {
  if (run.signal?.aborted === true) throw new RenderCancelledError();
}

/** The screening pass: enough to see any mark a reader could. */
export const SCREEN_DPI = 150;
/** The proof of a removal: the resolution of a good office printer. */
export const PROOF_DPI = 300;
