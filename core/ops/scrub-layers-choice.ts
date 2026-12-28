/**
 * The checklist's three layer lines, carried out together (one reading of the
 * file decides all three) and, when pages can be drawn, proved.
 *
 * The proof: every page the removal rewrites is drawn before and after, with
 * the layers the screen shows and with the layers that print. Removing a layer
 * that no reading of the file shows changes neither picture. If one changes –
 * the reading of the file and the drawing disagree about a layer – the removal
 * is not kept: `LayersChangedPagesError` is thrown, and the caller starts the
 * run again without the layer lines and says so. The picture a line was ticked
 * to change (the print picture, for content that shows only when printed) is
 * not compared on the pages that hold such content.
 */

import { PDFArray, PDFName, type PDFDocument } from 'pdf-lib';
import type { HiddenCategory } from '@shared/types';
import { pagesPhrase } from '@shared/page-phrase';
import {
  LayersNotCheckedError,
  removeHiddenLayers,
  type LayerKind,
  type LayersRemoved,
} from './scrub-layers';
import { surveyLayers } from './scrub-layers-survey';
import { UNSEEABLE_LEVELS, difference } from './scrub-render-pixels';
import {
  PROOF_DPI,
  throwIfCancelled,
  type DrawnFile,
  type DrawnFor,
  type DrawnWith,
  type RenderRun,
} from './scrub-render-port';
import { SheetError, pagesSheet } from './scrub-render-sheet';

/** Each layer line, the kind of layer it removes, and the receipt's words for what went. */
export const LAYER_CATEGORIES: readonly (readonly [HiddenCategory, LayerKind, string])[] = [
  ['hidden-layers', 'hidden', 'Hidden layers and what was on them'],
  ['print-layers', 'elsewhere', 'Layers that showed only when printed, and what was on them'],
  ['screen-layers', 'screen-only', 'Layers that showed on screen but did not print'],
];

export const LAYERS_PHASE = 'Proving the layer removal by drawing each changed page';

/** Removing the layers changed a page's picture. The document handed in is no longer usable. */
export class LayersChangedPagesError extends Error {
  override name = 'LayersChangedPagesError';
  readonly pages: number[];

  constructor(pages: number[]) {
    const many = pages.length > 1;
    super(
      `Removing the layers changed how ${pagesPhrase(pages)} ${many ? 'look' : 'looks'} on screen or in print, ` +
        'so no layers were removed. Use Redact on what should not be in the file.'
    );
    this.pages = pages;
  }
}

const BATCH = 8;

interface Batch {
  pages: number[];
  /** The pages as they were, cut out before anything was removed. */
  before: Uint8Array;
  commented: boolean;
}

function hasAnnotations(document: PDFDocument, pageNumber: number): boolean {
  const annots = document.getPage(pageNumber - 1).node.lookup(PDFName.of('Annots'));
  return annots instanceof PDFArray && annots.size() > 0;
}

/** The pictures the ticked lines were ticked to change, by page: those are not compared. */
function expectedChanges(
  document: PDFDocument,
  take: ReadonlySet<LayerKind>
): { pages: number[]; skip: (page: number, layers: DrawnFor) => boolean } {
  const survey = surveyLayers(document, take);
  const found = (page: number, kind: LayerKind): boolean =>
    take.has(kind) && survey.pages[page - 1]?.found.has(kind) === true;
  return {
    pages: survey.pages.flatMap((verdict, index) => (verdict.changed ? [index + 1] : [])),
    skip: (page, layers) =>
      found(page, 'screen-only') || (layers === 'print' && found(page, 'elsewhere')),
  };
}

async function samePictures(
  files: { before: DrawnFile; after: DrawnFile },
  index: number,
  ways: readonly (readonly [DrawnWith, DrawnFor])[]
): Promise<boolean> {
  for (const [annotations, layers] of ways) {
    const was = await files.before.picture(index + 1, PROOF_DPI, annotations, layers);
    const now = await files.after.picture(index + 1, PROOF_DPI, annotations, layers);
    if (was.widthPx !== now.widthPx || was.heightPx !== now.heightPx) return false;
    if (difference(was, now, UNSEEABLE_LEVELS, []).count > 0) return false;
  }
  return true;
}

interface Proving {
  document: PDFDocument;
  run: RenderRun;
  skip: (page: number, layers: DrawnFor) => boolean;
  failed: number[];
  undrawn: number[];
}

async function proveBatch(proving: Proving, batch: Batch): Promise<void> {
  const { document, run } = proving;
  const before = await run.port.open(batch.before);
  try {
    const after = await run.port.open(await pagesSheet(document, batch.pages, batch.commented));
    try {
      for (const [index, page] of batch.pages.entries()) {
        throwIfCancelled(run);
        const kinds: DrawnWith[] = batch.commented ? ['none', 'all'] : ['none'];
        const ways = kinds.flatMap((kind) =>
          (['screen', 'print'] as const)
            .filter((layers) => !proving.skip(page, layers))
            .map((layers) => [kind, layers] as const)
        );
        const same = await samePictures({ before, after }, index, ways).catch(() => null);
        if (same === null) proving.undrawn.push(page);
        else if (!same) proving.failed.push(page);
      }
    } finally {
      await after.close();
    }
  } finally {
    await before.close();
  }
}

/** `removeHiddenLayers`, with every rewritten page drawn before and after. */
async function removeProved(
  document: PDFDocument,
  take: ReadonlySet<LayerKind>,
  run: RenderRun,
  unchecked: string[]
): Promise<LayersRemoved> {
  const expected = expectedChanges(document, take);
  const batches: Batch[] = [];
  try {
    for (let start = 0; start < expected.pages.length; start += BATCH) {
      const pages = expected.pages.slice(start, start + BATCH);
      const commented = pages.some((page) => hasAnnotations(document, page));
      batches.push({ pages, commented, before: await pagesSheet(document, pages, commented) });
    }
  } catch (error) {
    if (!(error instanceof SheetError)) throw error;
    batches.length = 0;
    unchecked.push('The pages changed by removing layers could not be drawn to double-check it.');
  }
  const removed = await removeHiddenLayers(document, take);
  const proving: Proving = { document, run, skip: expected.skip, failed: [], undrawn: [] };
  let done = 0;
  for (const batch of batches) {
    await proveBatch(proving, batch);
    done += batch.pages.length;
    run.onProgress?.(done, expected.pages.length, LAYERS_PHASE);
  }
  if (proving.failed.length > 0) throw new LayersChangedPagesError(proving.failed);
  if (proving.undrawn.length > 0) {
    unchecked.push(
      `Removing layers changed ${pagesPhrase(proving.undrawn)}, which could not be drawn to double-check it.`
    );
  }
  return removed;
}

/**
 * Removes the layer kinds whose lines are ticked; returns the receipt's lines.
 * Layers whose visibility cannot be worked out are left alone, and said: a
 * refusal here must not cost the attorney every other removal in the run.
 */
export async function removeLayersOrSay(
  document: PDFDocument,
  chosen: ReadonlySet<HiddenCategory>,
  unchecked: string[],
  run?: RenderRun
): Promise<string[]> {
  const ticked = LAYER_CATEGORIES.filter(([category]) => chosen.has(category));
  const take = new Set(ticked.map(([, kind]) => kind));
  try {
    const removed =
      run === undefined
        ? await removeHiddenLayers(document, take)
        : await removeProved(document, take, run, unchecked);
    return ticked.flatMap(([, kind, label]) =>
      removed.removed[kind] > 0 ? [`${label} (${removed.removed[kind]})`] : []
    );
  } catch (error) {
    if (!(error instanceof LayersNotCheckedError)) throw error;
    unchecked.push(error.message);
    return [];
  }
}
