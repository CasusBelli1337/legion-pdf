/**
 * The cleaned file, re-opened and checked before anyone is told it is clean.
 * Every promise the receipt makes is a check here; a check that fails throws,
 * and the cleaned bytes are never adopted.
 */

import { PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import type { ScrubMetadataOptions } from '@shared/types';
import { countAttachments } from './attachments';
import { loadPdf } from './pdf-io';
import { countComments } from './scrub-comments';
import { unreachableRefs } from './scrub-reachable';

function dictsWith(document: PDFDocument, key: string): number {
  const name = PDFName.of(key);
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => (object instanceof PDFStream ? object.dict : object))
    .filter((object) => object instanceof PDFDict && object.has(name)).length;
}

function embeddedFileStreams(document: PDFDocument): number {
  return document.context
    .enumerateIndirectObjects()
    .filter(
      ([, object]) =>
        object instanceof PDFStream &&
        object.dict.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'EmbeddedFile'
    ).length;
}

function structureFailures(document: PDFDocument, raw: string): string[] {
  const failed: string[] = [];
  if (raw.split('startxref').length - 1 !== 1) {
    failed.push('the file still holds earlier saved versions');
  }
  if (unreachableRefs(document.context).length > 0) {
    failed.push('unused pieces are still in the file');
  }
  return failed;
}

function carrierFailures(document: PDFDocument, options: ScrubMetadataOptions): string[] {
  const failed: string[] = [];
  if (options.clearInfoDict && document.context.trailerInfo.Info !== undefined) {
    failed.push('the document properties are still there');
  }
  if (options.clearXmp && dictsWith(document, 'Metadata') + dictsWith(document, 'PieceInfo') > 0) {
    failed.push('metadata is still attached');
  }
  if (options.removeAttachments && countAttachments(document) + embeddedFileStreams(document) > 0) {
    failed.push('attached files are still there');
  }
  if (options.removeComments === true && countComments(document) > 0) {
    failed.push('comments are still there');
  }
  return failed;
}

/** Throws, naming what survived, unless the saved file keeps every promise. */
export async function proveScrubbed(
  bytes: Uint8Array,
  options: ScrubMetadataOptions
): Promise<void> {
  const document = await loadPdf(bytes, 'cleaned document');
  const raw = Buffer.from(bytes).toString('latin1');
  const failed = [...structureFailures(document, raw), ...carrierFailures(document, options)];
  if (failed.length === 0) return;
  throw new Error(
    `The hidden information was NOT removed: ${failed.join(', ')}. Your document was not changed.`
  );
}
