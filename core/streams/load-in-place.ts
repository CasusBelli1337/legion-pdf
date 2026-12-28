/**
 * Parsing a PDF without copying it.
 *
 * pdf-lib cuts every stream out of the file with `bytes.slice()`, which on a
 * Uint8Array is a copy: opening a 286 MB scan held a second 286 MB of pictures
 * nobody was going to change, and each look at the file (recognize, check for
 * signatures, count the pages) left another behind. `Buffer.slice()` is a VIEW
 * of the same memory, so a file handed over as a Buffer is parsed in place.
 *
 * Nothing may write into a stream's `contents` after this: they are the
 * caller's own bytes. The engine never does; it replaces a stream instead.
 */

import { PDFDocument } from 'pdf-lib';

/** Encrypted files still open read-only; metadata is never rewritten behind the user. */
const LOAD_OPTIONS = { ignoreEncryption: true, updateMetadata: false } as const;

export function loadInPlace(bytes: Uint8Array): Promise<PDFDocument> {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return PDFDocument.load(view, LOAD_OPTIONS);
}
