/**
 * Reading one content stream's bytes, and writing the rewritten bytes back to
 * the same place. A page's /Contents array is one logical stream split across
 * objects, so it is read joined and written through core/edit, which knows how
 * to hand each part its share of an edit. A form XObject, tiling pattern or
 * appearance is one stream, replaced at its own reference.
 */

import { PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import type { PDFDict, PDFPage, PDFStream } from 'pdf-lib';
import { contentStreamsOf } from '../edit/page-resources';
import { decodeCapped, throwIfTooLarge } from '../streams/decode-capped';
import { applyStreamEdits, joinStreams } from '../edit/remove-text-in-rect';
import { applyEdits, type ShowEdit } from '../edit/rewrite-shows';
import type { Edit } from './scrub-layers-lex';

export type StreamSource =
  | { kind: 'page'; page: PDFPage; pageNumber: number }
  | { kind: 'form'; holder: PDFDict; key: PDFName; stream: PDFStream };

export interface ReadStream {
  content: Uint8Array;
  commit(edits: readonly Edit[]): void;
}

function asShowEdits(edits: readonly Edit[]): ShowEdit[] {
  return edits.map((edit) => ({ ...edit, glyphsRemoved: 0, bytesRemoved: 0 }));
}

function writeForm(holder: PDFDict, key: PDFName, stream: PDFRawStream, bytes: Uint8Array): void {
  const { context } = holder;
  const dict = stream.dict.clone(context);
  for (const stale of ['Filter', 'DecodeParms', 'DL']) dict.delete(PDFName.of(stale));
  dict.set(PDFName.Length, PDFNumber.of(bytes.length));
  const next = PDFRawStream.of(dict, bytes);
  const held = holder.get(key);
  if (held instanceof PDFRef) context.assign(held, next);
  else holder.set(key, next);
}

function readForm(holder: PDFDict, key: PDFName, stream: PDFStream): ReadStream | null {
  if (!(stream instanceof PDFRawStream)) return null;
  const content = decodeCapped(stream);
  return {
    content,
    commit: (edits) => writeForm(holder, key, stream, applyEdits(content, asShowEdits(edits))),
  };
}

function readPage(page: PDFPage, pageNumber: number): ReadStream {
  const joined = joinStreams(contentStreamsOf(page, pageNumber));
  return {
    content: joined.bytes,
    commit: (edits) => applyStreamEdits(page, joined, asShowEdits(edits)),
  };
}

/**
 * The stream's decoded bytes and how to write it back, or null when it cannot
 * be read: an encoding pdf-lib cannot decode, or a page whose parts are not
 * separate stream objects. A stream too large to unpack stops the operation.
 */
export function readStreamWith(source: StreamSource): ReadStream | null {
  try {
    return source.kind === 'page'
      ? readPage(source.page, source.pageNumber)
      : readForm(source.holder, source.key, source.stream);
  } catch (error) {
    throwIfTooLarge(error);
    return null;
  }
}
