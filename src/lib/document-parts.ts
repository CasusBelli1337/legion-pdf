/**
 * The window's half of `#seam:document-parts`: a large document's session
 * arrives with empty bytes and the version they stand for, and the bytes are
 * fetched from the main process only when pdf.js is about to parse them, into
 * the very buffer it takes over. The window then holds a large scan once
 * instead of twice, and never while it is also in flight.
 *
 * The empty array still identifies its version everywhere bytes are used as a
 * key. Anything that tried to READ it would meet 0 bytes, which every reader
 * in the app refuses out loud.
 */

import type { DocumentSession } from '@shared/types';

interface Source {
  docId: string;
  version: number;
  byteLength: number;
}

const sources = new WeakMap<Uint8Array, Source>();

/** Call as each session arrives, before anything loads its bytes. */
export function rememberParts({
  id,
  bytes,
  inParts,
}: Pick<DocumentSession, 'id' | 'bytes' | 'inParts'>): void {
  if (inParts !== undefined) sources.set(bytes, { docId: id, ...inParts });
}

/** How big the document really is, whether or not its bytes are here. */
export function byteLengthOf({ bytes, inParts }: DocumentSession): number {
  return inParts?.byteLength ?? bytes.byteLength;
}

/**
 * `next`, keeping `current`'s bytes when they are the same version. Saving
 * changes the file on disk and not the document, so a large scan on screen is
 * not fetched and parsed all over again.
 */
export function keepingSameBytes(current: DocumentSession, next: DocumentSession): DocumentSession {
  const isSame = next.inParts !== undefined && next.inParts.version === current.inParts?.version;
  return isSame ? { ...next, bytes: current.bytes } : next;
}

async function fetchAll({ docId, version, byteLength }: Source): Promise<Uint8Array> {
  const whole = new Uint8Array(byteLength);
  let at = 0;
  while (at < byteLength) {
    const part = await window.librarius.file.readPart(docId, version, at);
    if (part.byteLength === 0 || at + part.byteLength > byteLength) {
      throw new Error('The document did not arrive whole, so it was not shown.');
    }
    whole.set(part, at);
    at += part.byteLength;
  }
  return whole;
}

/** The document's bytes in a buffer the caller may give away. Never empty. */
export async function ownedBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const source = sources.get(bytes);
  if (source !== undefined) return fetchAll(source);
  if (bytes.byteLength === 0) throw new Error('Cannot open an empty document.');
  return new Uint8Array(bytes);
}
