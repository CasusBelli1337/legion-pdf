/**
 * Attached files whose contents cannot be searched.
 *
 * A Word file, a spreadsheet or a zip attached to a PDF is compressed inside
 * its own format; a name in it is invisible to every search this app can run.
 * "Not found" would be a guess, so these are reported as "could not be
 * searched" and, in a redaction, removed unless the attorney keeps them.
 */

import { PDFDict, PDFHexString, PDFName, PDFStream, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import type { TextCarrierHit } from '@shared/types';
import { decodedStream, pageAnnotations } from '@core/ops';
import type { PageAnnotation } from '@core/ops';
import { treeLeaves } from './carrier-walkers';

const SAMPLE = 4096;

/** True for bytes that read as text: mostly printable, or UTF-16 with its byte-order mark. */
export function readsAsText(bytes: Uint8Array): boolean {
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)) {
    return true;
  }
  const sample = bytes.subarray(0, SAMPLE);
  if (sample.length === 0) return true;
  const texty = sample.filter((byte) => byte === 9 || byte === 10 || byte === 13 || byte >= 32);
  const zeros = sample.filter((byte) => byte === 0).length;
  return zeros === 0 && texty.length / sample.length >= 0.95;
}

function fileStreamOf(document: PDFDocument, spec: PDFObject | undefined): PDFStream | undefined {
  const dict = spec === undefined ? undefined : document.context.lookup(spec);
  if (!(dict instanceof PDFDict)) return undefined;
  const files = dict.lookupMaybe(PDFName.of('EF'), PDFDict);
  const file = files?.lookup(PDFName.of('F')) ?? files?.lookup(PDFName.of('UF'));
  return file instanceof PDFStream ? file : undefined;
}

function nameOf(document: PDFDocument, spec: PDFObject | undefined): string {
  const dict = spec === undefined ? undefined : document.context.lookup(spec);
  if (!(dict instanceof PDFDict)) return 'an attached file';
  const name =
    dict.lookupMaybe(PDFName.of('UF'), PDFString, PDFHexString) ??
    dict.lookupMaybe(PDFName.of('F'), PDFString, PDFHexString);
  const text = name?.decodeText() ?? '';
  return text === '' ? 'an attached file' : `"${text}"`;
}

function unsearchable(stream: PDFStream | undefined): boolean {
  if (stream === undefined) return false;
  const bytes = decodedStream(stream);
  return bytes === null || !readsAsText(bytes);
}

/** File attachments pinned to pages whose contents cannot be searched. */
export function unsearchablePinnedFiles(document: PDFDocument): PageAnnotation[] {
  return pageAnnotations(document).filter(
    (entry) =>
      entry.subtype === 'FileAttachment' &&
      unsearchable(fileStreamOf(document, entry.dict.get(PDFName.of('FS'))))
  );
}

/** Every attached file that cannot be searched, as census hits with no term. */
export function unsearchableAttachments(document: PDFDocument): TextCarrierHit[] {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const tree = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const listed = treeLeaves(document, tree, 'Names')
    .filter((_value, index) => index % 2 === 1)
    .filter((spec) => unsearchable(fileStreamOf(document, spec)))
    .map((spec): TextCarrierHit => ({
      kind: 'attachment',
      term: '',
      where: `attached file ${nameOf(document, spec)}`,
      unsearchable: true,
    }));
  const pinned = unsearchablePinnedFiles(document).map((entry): TextCarrierHit => ({
    kind: 'attachment',
    term: '',
    page: entry.page,
    where: `attached file ${nameOf(document, entry.dict.get(PDFName.of('FS')))} on page ${entry.page}`,
    unsearchable: true,
  }));
  return [...listed, ...pinned];
}
