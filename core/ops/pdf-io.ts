/**
 * Loading, saving, and the count verification every op runs before it returns.
 * Nothing in core/ops writes a result without proving it re-opens with the page
 * count the caller expected — silent under-production is the failure this
 * codebase fears most, and it looks exactly like success.
 */

import { PDFDocument } from 'pdf-lib';
import type { OpResult } from '@shared/types';
import { EmptyDocumentError, assertPageLimit } from '../pdf-meta';
import { loadInPlace } from '../streams/load-in-place';
import { assertUnpackedWhole } from '../streams/parser-streams';
import { settleAndPrune, unreachableRefs } from './scrub-reachable';
import { cutStrayPages, strayPageCount } from './scrub-pages';
import { unusedFormResources } from './form-resources';
import { pagesHoldingUnusedResources } from './scrub-resources';
import { pagesPhrase } from '@shared/page-phrase';
import { countOf } from '@shared/plural';

/** Reports "current of total" while a multi-page op runs. Wired to `ops:progress`. */
export type ProgressReporter = (current: number, total: number) => void;

/**
 * Parses bytes into a document, refusing loudly an empty or page-less file, one
 * past the page limit (a file combined or inserted from disk comes in here), and
 * one with a packed part that unpacks past the size limit.
 */
export async function loadPdf(bytes: Uint8Array, label = 'document'): Promise<PDFDocument> {
  if (bytes.byteLength === 0) {
    throw new EmptyDocumentError(`The ${label} is empty (0 bytes) – nothing to work with.`);
  }
  const document = await loadInPlace(bytes);
  assertUnpackedWhole(document);
  if (document.getPageCount() < 1) {
    throw new EmptyDocumentError(`The ${label} reports zero pages – refusing to work on it.`);
  }
  assertPageLimit(document.getPageCount());
  return document;
}

/** A blank document with no producer/creator stamp of its own. */
export function createPdf(): Promise<PDFDocument> {
  return PDFDocument.create({ updateMetadata: false });
}

/**
 * Serializes and refuses to hand back an empty byte array. Every write leaves
 * as ONE revision holding only reachable objects (scrub-reachable.ts): what an
 * op deleted, replaced or inherited from an earlier revision is not written.
 */
export async function savePdf(document: PDFDocument, label = 'result'): Promise<Uint8Array> {
  cutStrayPages(document);
  await settleAndPrune(document);
  const bytes = await document.save({ updateFieldAppearances: false });
  if (bytes.byteLength === 0) {
    throw new Error(`Writing the ${label} produced no bytes – the operation was abandoned.`);
  }
  return bytes;
}

/**
 * The single exit door for every op: save, re-open the SAVED bytes, and prove
 * the page count matches what the op promised. Verifying the output rather than
 * the in-memory document is the point — it catches a writer that dropped pages.
 */
export async function finish<T>(
  document: PDFDocument,
  pagesIn: number,
  expectedOut: number,
  detail: T,
  label = 'result'
): Promise<OpResult<T>> {
  const bytes = await savePdf(document, label);
  return sealResult(bytes, pagesIn, expectedOut, detail, label);
}

/**
 * What every write must look like, checked on the written bytes: one revision,
 * nothing unreferenced, no page object outside the page tree, and no page
 * holding resources it never uses (a removed page's picture behind a shared
 * dictionary). A file that fails is a file that still holds something the
 * attorney removed.
 */
function assertWrittenClean(document: PDFDocument, bytes: Uint8Array, label: string): void {
  const problems: string[] = [];
  if (Buffer.from(bytes).toString('latin1').split('startxref').length !== 2) {
    problems.push('it holds more than one saved version');
  }
  if (unreachableRefs(document.context).length > 0) problems.push('it holds unused pieces');
  if (strayPageCount(document) > 0) problems.push('it holds pages that are not in the document');
  const unused = pagesHoldingUnusedResources(document);
  if (unused.length > 0) {
    problems.push(
      `${pagesPhrase(unused)} ${unused.length === 1 ? 'holds' : 'hold'} pictures or fonts nothing on ${unused.length === 1 ? 'it' : 'them'} uses`
    );
  }
  if (unusedFormResources(document) > 0) {
    problems.push("the form's default list holds pictures or fonts no field uses");
  }
  if (problems.length === 0) return;
  throw new Error(`The ${label} was not kept: ${problems.join(' and ')}.`);
}

/** `finish` for ops that already hold their output bytes (split parts, extracts). */
export async function sealResult<T>(
  bytes: Uint8Array,
  pagesIn: number,
  expectedOut: number,
  detail: T,
  label = 'result'
): Promise<OpResult<T>> {
  if (bytes.byteLength === 0) {
    throw new Error(`The ${label} came back empty – refusing to report success.`);
  }
  const written = await loadInPlace(bytes);
  assertWrittenClean(written, bytes, label);
  const pagesOut = written.getPageCount();
  if (pagesOut !== expectedOut) {
    throw new Error(
      `The ${label} came out with ${countOf(pagesOut, 'page')} where ${expectedOut} were expected – ` +
        'the operation was abandoned rather than saved.'
    );
  }
  return { bytes, pagesIn, pagesOut, detail };
}
