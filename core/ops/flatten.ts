/**
 * Flatten annotations into the page (F-9). Every annotation with a normal
 * appearance stream is painted into the page content at its rectangle and its
 * object is removed, so nothing survives as something a reader could move,
 * edit, or delete — signature and text-box widgets, highlights and stamps
 * included.
 *
 * Two kinds are NOT flattened, and the receipt says so. Sticky notes (with
 * their pop-ups and replies) are REMOVED: a note is the reader's aside, not
 * part of the page, so baking its icon in would put a permanent yellow square
 * on a filed document, and leaving it would send the attorney's private notes
 * out with a document they flattened to make it final. Undo brings them back.
 * Links stay: they carry no ink, and flattening would only stop them working.
 */

import {
  PDFDict,
  PDFName,
  PDFRef,
  PDFStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import type { PDFDocument, PDFObject, PDFPage } from 'pdf-lib';
import type { FlattenDetail, FlattenOptions, OpResult } from '@shared/types';
import { privatizePageContents } from '../stamps/page-contents';
import {
  appearanceMatrix,
  appearanceStreamRef,
  ensureFormXObject,
  isHidden,
} from './flatten-appearance';
import { pruneFormFields, removeAcroForm } from './flatten-forms';
import { normalizePages } from './page-selection';
import { finish, loadPdf, type ProgressReporter } from './pdf-io';
import { subtypeOf } from './scrub-comments';
import { unlinkEverywhere } from './scrub-reachable';

interface PageFlattenResult {
  painted: number;
  removed: PDFRef[];
  notesRemoved: number;
  linksKept: number;
}

const NOTE = 'Text';
const LINK = 'Link';
const POPUP = 'Popup';

function paintAppearance(
  document: PDFDocument,
  page: PDFPage,
  annotation: PDFDict,
  name: string
): boolean {
  const streamRef = appearanceStreamRef(document, annotation);
  const stream =
    streamRef === undefined ? undefined : document.context.lookupMaybe(streamRef, PDFStream);
  if (streamRef === undefined || stream === undefined) return false;

  privatizePageContents(page);
  ensureFormXObject(stream);
  page.node.setXObject(PDFName.of(name), streamRef);
  const [a, b, c, d, e, f] = appearanceMatrix(annotation, stream);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(a, b, c, d, e, f),
    drawObject(name),
    popGraphicsState()
  );
  return true;
}

/** What happens to one annotation: kept as it is, removed unpainted, or painted in. */
function fateOf(subtype: string): 'keep' | 'drop' | 'paint' {
  if (subtype === LINK) return 'keep';
  return subtype === NOTE || subtype === POPUP ? 'drop' : 'paint';
}

/** Paints an annotation that is meant to be drawn; notes and hidden ones are not. */
function paintIfDrawn(
  document: PDFDocument,
  page: PDFPage,
  annotation: PDFDict | undefined,
  name: string
): boolean {
  if (annotation === undefined || isHidden(annotation)) return false;
  if (fateOf(subtypeOf(annotation)) !== 'paint') return false;
  return paintAppearance(document, page, annotation, name);
}

function flattenPage(document: PDFDocument, pageNumber: number): PageFlattenResult {
  const page = document.getPage(pageNumber - 1);
  const annotations = page.node.Annots();
  const result: PageFlattenResult = { painted: 0, removed: [], notesRemoved: 0, linksKept: 0 };
  if (annotations === undefined) return result;

  const kept: PDFObject[] = [];
  for (let index = 0; index < annotations.size(); index += 1) {
    const entry = annotations.get(index);
    const annotation = annotations.lookupMaybe(index, PDFDict);
    const subtype = subtypeOf(annotation);
    if (fateOf(subtype) === 'keep') {
      kept.push(entry);
      result.linksKept += 1;
      continue;
    }
    if (subtype === NOTE) result.notesRemoved += 1;
    const name = `LibrariusFlat${pageNumber}_${index}`;
    if (paintIfDrawn(document, page, annotation, name)) result.painted += 1;
    if (entry instanceof PDFRef) result.removed.push(entry);
  }

  if (kept.length === 0) page.node.delete(PDFName.of('Annots'));
  else page.node.set(PDFName.of('Annots'), document.context.obj(kept));
  return result;
}

export async function flattenAnnotations(
  bytes: Uint8Array,
  options: FlattenOptions,
  onProgress?: ProgressReporter
): Promise<OpResult<FlattenDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const pages =
    options.pages === undefined
      ? document.getPageIndices().map((index) => index + 1)
      : normalizePages(options.pages, pagesIn, 'pages to flatten');

  const detail: FlattenDetail = { annotationsFlattened: 0, notesRemoved: 0, linksKept: 0 };
  const removed: PDFRef[] = [];
  pages.forEach((pageNumber, position) => {
    const result = flattenPage(document, pageNumber);
    detail.annotationsFlattened += result.painted;
    detail.notesRemoved += result.notesRemoved;
    detail.linksKept += result.linksKept;
    removed.push(...result.removed);
    onProgress?.(position + 1, pages.length);
  });

  // Nothing to flatten is no change: the same bytes go back, so the document stays as it was
  // (no unsaved-changes mark, no Undo step) and the receipt says there was nothing to do.
  if (removed.length === 0 && detail.annotationsFlattened === 0) {
    return { bytes, pagesIn, pagesOut: pagesIn, detail };
  }
  if (pages.length === pagesIn) removeAcroForm(document);
  else pruneFormFields(document, new Set(removed.map((ref) => ref.tag)));
  // Cut every other reference (a tagged file's structure tree, a reply), so
  // the flattened annotations and their text are not written out again.
  unlinkEverywhere(document.context, removed);

  return finish(document, pagesIn, pagesIn, detail, 'flattened document');
}
