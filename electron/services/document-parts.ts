/**
 * A large document goes to the window in parts (`#seam:document-parts`).
 *
 * One message carrying a whole 286 MB scan costs a copy to pack it, a copy in
 * flight and one more on each side of the preload, all alive at once. So a
 * session for a large document leaves here with EMPTY bytes and the name of its
 * version; the window asks for that version a part at a time, straight into the
 * one buffer it draws from (`src/lib/document-parts.ts`).
 */

import { DOCUMENT_PART_BYTES, LARGE_DOCUMENT_BYTES } from '@shared/size-limits';
import type { DocumentSession } from '@shared/types';

const versions = new WeakMap<Uint8Array, number>();
let nextVersion = 1;

/** A number that names these exact bytes for as long as the app runs. */
function versionOf(bytes: Uint8Array): number {
  const known = versions.get(bytes);
  if (known !== undefined) return known;
  const version = nextVersion++;
  versions.set(bytes, version);
  return version;
}

/** The session as the window gets it: whole when small, in parts when large. */
export function forWindow<S extends DocumentSession>(
  session: S,
  largeFrom: number = LARGE_DOCUMENT_BYTES
): S {
  const { byteLength } = session.bytes;
  if (byteLength < largeFrom) return session;
  return {
    ...session,
    bytes: new Uint8Array(0),
    inParts: { version: versionOf(session.bytes), byteLength },
  };
}

/**
 * One part of a version still held (the current one, or one Undo keeps: the
 * window may be drawing the version a change has just replaced).
 */
export function readPart(
  held: readonly Uint8Array[],
  version: number,
  offset: number,
  partBytes: number = DOCUMENT_PART_BYTES
): Uint8Array {
  const bytes = held.find((candidate) => versions.get(candidate) === version);
  if (bytes === undefined) {
    throw new Error('This document has changed since it was last shown. Try that again.');
  }
  if (offset < 0 || offset >= bytes.byteLength) {
    throw new RangeError(
      `There is no part at ${offset} in a document of ${bytes.byteLength} bytes.`
    );
  }
  // A copy, never a view: a message carries the whole buffer behind a view.
  return bytes.slice(offset, offset + partBytes);
}
