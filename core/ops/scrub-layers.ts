/**
 * Hidden layers: optional content no reading of the file shows.
 *
 * A layer switched off for screen, print and export alike is invisible, but
 * every word and picture on it is still in the file, one click in a layers
 * panel away. The promise here: afterwards nothing that was on such a layer
 * remains, its machinery is gone (so it cannot be switched back on), and
 * everything on a layer that shows everywhere is merged into the page and
 * draws exactly as before.
 *
 * A layer that is off on screen but prints (or exports, or shows in another
 * reader) is NOT hidden: a reader would have seen it on paper. It is counted
 * apart, removed only when the attorney ticks it, and otherwise left a
 * working layer. The same goes for content that shows on screen but is set
 * not to print.
 *
 * "Could not check" is said, never guessed: when any stream, XObject or
 * annotation uses a layer whose visibility cannot be worked out (a visibility
 * expression that cannot be evaluated, a page whose bytes cannot be read, an
 * encrypted file), `removeHiddenLayers` throws `LayersNotCheckedError` BEFORE
 * changing anything, naming the pages, and the caller reports them.
 * `uncheckedLayerPages` gives the same pages without removing anything.
 */

import { PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { commitSurvey, stripMachinery } from './scrub-layers-strip';
import { layerCount, type LayerKind } from './scrub-layers-state';
import { HIDDEN_EVERYWHERE, surveyLayers, type Survey, type Verdict } from './scrub-layers-survey';

export type { LayerKind } from './scrub-layers-state';

/** Layer removal refused to start: these pages use a layer it cannot judge. Nothing was changed. */
export class LayersNotCheckedError extends Error {
  override name = 'LayersNotCheckedError';
  readonly pages: number[];

  constructor(pages: number[]) {
    const where = pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.join(', ')}`;
    super(
      `The layers on ${where} could not be checked, so no layers were removed. ` +
        'Use Redact on those pages to be sure.'
    );
    this.pages = pages;
  }
}

function pagesWhere(survey: Survey, test: (verdict: Verdict) => boolean): number[] {
  return survey.pages.flatMap((verdict, index) => (test(verdict) ? [index + 1] : []));
}

/** An encrypted file's streams cannot be read here, so none of its layers can be checked. */
function unchecked(document: PDFDocument, survey: Survey): number[] {
  const encrypted = document.context.trailerInfo.Encrypt !== undefined;
  if (encrypted && document.catalog.has(PDFName.of('OCProperties'))) {
    return survey.pages.map((_verdict, index) => index + 1);
  }
  return pagesWhere(survey, (verdict) => verdict.unknown);
}

export interface LayerFinding {
  count: number;
  /** 1-based pages whose content, XObjects or annotations are on such a layer. */
  pages: number[];
}

function findingOf(survey: Survey, kind: LayerKind): LayerFinding {
  return {
    count: layerCount(survey.state, kind),
    pages: pagesWhere(survey, (verdict) => verdict.found.has(kind)),
  };
}

/**
 * The layers no reading of the file shows (`count`, `pages`), and apart from
 * them the two kinds a reader does see somewhere: content off on screen that
 * prints, exports or shows in another reader (`printOnly`), and content on
 * screen that is left off the paper (`screenOnly`). Changes nothing.
 */
export function hiddenLayers(
  document: PDFDocument
): LayerFinding & { printOnly: LayerFinding; screenOnly: LayerFinding } {
  const survey = surveyLayers(document);
  return {
    ...findingOf(survey, 'hidden'),
    printOnly: findingOf(survey, 'elsewhere'),
    screenOnly: findingOf(survey, 'screen-only'),
  };
}

/** Pages using a layer whose visibility cannot be worked out. Changes nothing. */
export function uncheckedLayerPages(document: PDFDocument): number[] {
  return unchecked(document, surveyLayers(document));
}

export interface LayersRemoved {
  /** The layers no reading showed that were removed (as `hiddenLayers` counts them). */
  layersRemoved: number;
  /** The same for each kind that was taken; 0 for a kind left in place. */
  removed: Record<LayerKind, number>;
  pagesChanged: number[];
}

/**
 * Deletes everything on the layers of the kinds in `take` (by default only
 * those no reading of the file shows), merges layers that show everywhere into
 * their pages, and removes the machinery of both. A layer of a kind that was
 * not taken stays exactly as it is, still a layer: merging it would make
 * print-only content show on screen, or screen-only content print.
 * `pagesChanged` lists every page whose drawing instructions were rewritten
 * (merging a visible layer included) or that lost an annotation or picture.
 *
 * Async because hidden text that shares a line with visible text is replaced
 * by a pen move measured from the font's widths, which are read asynchronously.
 */
export async function removeHiddenLayers(
  document: PDFDocument,
  take: ReadonlySet<LayerKind> = HIDDEN_EVERYWHERE
): Promise<LayersRemoved> {
  const survey = surveyLayers(document, take);
  const pages = unchecked(document, survey);
  if (pages.length > 0) throw new LayersNotCheckedError(pages);
  const counted = (kind: LayerKind): number =>
    take.has(kind) ? layerCount(survey.state, kind) : 0;
  const removed = {
    hidden: counted('hidden'),
    elsewhere: counted('elsewhere'),
    'screen-only': counted('screen-only'),
  };
  await commitSurvey(document, survey);
  stripMachinery(document, survey.kept);
  return {
    layersRemoved: removed.hidden,
    removed,
    pagesChanged: pagesWhere(survey, (verdict) => verdict.changed),
  };
}
