/**
 * The redaction run, end to end and in one place: plan, rasterize, burn,
 * rebuild, verify.
 *
 * Rasters come from a port rather than an engine of our own — the renderer owns
 * the only pdfjs canvas, and using the SAME engine that drew the page on screen
 * is what makes "what you marked is what was destroyed" true.
 *
 * The verification pass is not a step the caller may skip: it runs here, before
 * the bytes are returned, and a failure throws. There is no code path in this
 * module that hands back an unverified document.
 */

import type { PDFDocument } from 'pdf-lib';
import type { VisibleFrame } from '../page-frame';
import { refuseOutOfView } from './out-of-view';
import { agrees, frameOf, keptFrameOf, type SourceFrame } from './reader-frame';
import type { RenderPort } from '../ops/scrub-render-port';
import { proveSavedBars } from './saved-proof';
import { assertFieldsCovered } from './field-coverage';
import type {
  OpResult,
  RedactApplyOptions,
  RedactVerifyResult,
  TextCarrierKind,
} from '@shared/types';
import { loadPdf, sealResult } from '@core/ops';
import { burnRects } from './burn';
import { proveMarksCoverText } from './coverage';
import type { MarkedInstance } from './coverage';
import { pdfRectToPixels } from './geometry';
import { assertRasterKeepsNoInk } from './ink-proof';
import { rebuildWithImagePages } from './image-pages';
import type { BurnedRaster } from './image-pages';
import { planRedactions } from './plan';
import type { RedactionPlan } from './plan';
import { allowedCarriersFor, assertVerified, censusOf, verifyRedaction } from './verify';
import type { VerifyTarget } from './verify';
import type { BurnedPage, PageRaster } from './types';

/** Plain-English phases; the panel shows them as "Photographing page 3 of 7". */
export const PHASE_RASTERIZE = 'Photographing page';
export const PHASE_REBUILD = 'Rebuilding page';
export const PHASE_VERIFY = 'Verifying';

export type RedactProgress = (
  phase: string,
  current: number,
  total: number,
  message?: string
) => void;

export interface RedactPorts {
  /** One page as a PNG at the requested DPI. Must throw rather than return empty. */
  rasterize(page: number, dpi: number): Promise<PageRaster>;
  /** Opens the serialized output independently of the source rasterizer. */
  render: RenderPort;
  /**
   * Makes the last change the caller will make to the file (a digital signature
   * the redaction broke is taken out), before anything is proved about it.
   */
  settle?(bytes: Uint8Array): Promise<Uint8Array>;
  onProgress?: RedactProgress;
}

export interface RedactionOutcome {
  result: OpResult<RedactVerifyResult>;
  frames: (SourceFrame | null)[];
  plan: RedactionPlan;
  /**
   * What the SOURCE held per term, counted before anything was burned. A second
   * verification (after re-OCR) has to reuse these: the source is gone by then,
   * and re-counting the output against itself would prove nothing.
   */
  targets: VerifyTarget[];
  /**
   * The burned rasters. An optional re-OCR reads copies made from THESE
   * (recognition-copy.ts), never a fresh render, so the text layer it writes is
   * derived from pixels the marks already destroyed.
   */
  burned: BurnedPage[];
  /** Info fields dropped because they quoted destroyed text. */
  droppedMetadata: string[];
  /** The carriers the second proof (after re-OCR) must hold to the same rule. */
  allowedCarriers: ReadonlySet<TextCarrierKind>;
}

async function burnPages(
  frames: (SourceFrame | null)[],
  plan: RedactionPlan,
  ports: RedactPorts,
  hits: readonly MarkedInstance[]
): Promise<BurnedPage[]> {
  const checked = new Map<number, PageRaster>();
  for (const [index, page] of plan.pages.entries()) {
    ports.onProgress?.(PHASE_RASTERIZE, index + 1, plan.pages.length, `Page ${page}`);
    const raster = await ports.rasterize(page, plan.dpi);
    if (raster.png.byteLength === 0) {
      throw new Error(`Page ${page} came out as an empty picture, so the redaction was stopped.`);
    }
    const geometry = frames[page - 1];
    if (!geometry) throw new Error(`Page ${page} has no visible area.`);
    if (!agrees(geometry, raster, plan.dpi))
      throw new Error(
        `The picture of page ${page} does not match the document, so nothing was changed.`
      );
    geometry.photo = { widthPx: raster.widthPx, heightPx: raster.heightPx };
    // Before anything is painted: no ink of a marked hit may show outside the marks (ink-proof.ts).
    assertRasterKeepsNoInk(
      page,
      raster,
      geometry,
      plan.marksByPage.get(page) ?? [],
      hits,
      plan.dpi
    );
    checked.set(page, raster);
  }
  // Finish comparing the entire selection before burning the first mark.
  return plan.pages.map((page) => {
    const raster = checked.get(page);
    const frame = frames[page - 1];
    if (!frame || !raster) throw new Error(`Page ${page} could not be photographed.`);
    checked.delete(page);
    return burnPage(page, raster, plan, frame);
  });
}

function burnPage(
  page: number,
  raster: PageRaster,
  plan: RedactionPlan,
  geometry: VisibleFrame
): BurnedPage {
  const marks = plan.marksByPage.get(page) ?? [];
  const rects = marks.map((rect) =>
    pdfRectToPixels(
      rect,
      geometry.rotation,
      geometry.crop,
      raster.widthPx,
      raster.heightPx,
      (plan.dpi / 72) * geometry.userUnit
    )
  );
  const burn = burnRects(raster.png, rects);
  if (burn.widthPx !== raster.widthPx || burn.heightPx !== raster.heightPx) {
    throw new Error(`Page ${page} came back at the wrong size, so the redaction was stopped.`);
  }
  return {
    page,
    png: burn.png,
    widthPx: burn.widthPx,
    heightPx: burn.heightPx,
    bars: rects,
    paintedPixels: burn.paintedPixels,
  };
}

/** Every page as it is shown; null for a kept page whose boxes make no sense. */
function framesOf(source: PDFDocument, plan: RedactionPlan): (SourceFrame | null)[] {
  return source
    .getPages()
    .map((page, index) => (plan.marksByPage.has(index + 1) ? frameOf(page) : keptFrameOf(page)));
}

function toRasters(burned: readonly BurnedPage[]): BurnedRaster[] {
  return burned.map(({ page, png, widthPx, heightPx }) => ({ page, png, widthPx, heightPx }));
}

/**
 * Destroy every marked region and prove it. Throws — never returns a result —
 * when the proof fails, so an unverified redaction cannot be adopted, saved, or
 * shown as a success.
 *
 * What is proved is that the MARKED copies are gone. Copies of the same term on
 * pages nobody marked are none of this run's business; the receipt counts them
 * so the attorney is told, and the document is still handed back.
 */
export async function applyRedactions(
  bytes: Uint8Array,
  options: RedactApplyOptions,
  ports: RedactPorts
): Promise<RedactionOutcome> {
  const source = await loadPdf(bytes, 'document being redacted');
  const plan = planRedactions(options, source.getPageCount());
  const frames = framesOf(source, plan);
  refuseOutOfView(options.boxes, frames);
  const targets = await censusOf(bytes, plan.strings, plan.markedInstances);

  // Every letter of every marked hit must lie inside a mark, or nothing is burned (coverage.ts).
  const coverage = await proveMarksCoverText(bytes, options);
  // A filled-in field on a page about to become a picture would be drawn into it (field-coverage.ts).
  assertFieldsCovered(source, plan.strings, plan.marksByPage);
  const burned = await burnPages(frames, plan, ports, coverage.instances);
  const keepQuotingComments = options.keepQuotingComments === true;
  const rebuild = await rebuildWithImagePages(
    bytes,
    toRasters(burned),
    { needles: plan.strings, marksByPage: plan.marksByPage, keepQuotingComments },
    (current, total) => ports.onProgress?.(PHASE_REBUILD, current, total)
  );

  // Whatever else will change the file changes it here: what is proved is what is kept.
  const settled = await (ports.settle?.(rebuild.bytes) ?? rebuild.bytes);
  await proveSavedBars(settled, plan, frames, ports.render, (current, total) =>
    ports.onProgress?.(PHASE_VERIFY, current, total)
  );
  const allowedCarriers = allowedCarriersFor(keepQuotingComments);
  const verified = await verifyRedaction({
    bytes: settled,
    targets,
    pagesRebuilt: plan.pages,
    expectNoTextOnRebuiltPages: true,
    instancesDestroyed: plan.instanceCount,
    allowedCarriers,
  });
  assertVerified(verified, allowedCarriers);

  return {
    result: await sealResult(
      settled,
      rebuild.pagesIn,
      rebuild.pagesIn,
      { ...verified, carryOver: rebuild.carryOver },
      'redacted document'
    ),
    allowedCarriers,
    frames,
    plan,
    targets,
    burned,
    droppedMetadata: rebuild.droppedMetadata,
  };
}
