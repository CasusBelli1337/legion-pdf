/**
 * What the main process knows about each open document's digital signatures,
 * and the one rule it enforces: bytes that Legion PDF changed never carry a
 * signature made on the bytes before the change.
 *
 * The doc store calls `settleSignatures` on every result an op hands it (and on
 * every new document it adopts). A signature found there is stale by
 * definition – the op rewrote the file – so it is removed, and what was removed
 * is remembered against the new bytes. Answers are kept per byte array, so
 * Undo back to the untouched signed file is "signed" again, and Redo is
 * "removed" again, with no bookkeeping in the store.
 */

import { detectSignatures, removeSignatures } from '@core/esign';
import type { SignatureRemoval, SignatureStatus } from '@shared/signed-pdf';

const known = new WeakMap<Uint8Array, SignatureStatus>();

/** The signature state of these exact bytes. Read once, then remembered. */
export async function signatureStatus(bytes: Uint8Array): Promise<SignatureStatus> {
  const remembered = known.get(bytes);
  if (remembered !== undefined) return remembered;
  const status: SignatureStatus = { signatures: await detectSignatures(bytes), removed: null };
  known.set(bytes, status);
  return status;
}

function removalOf(detail: SignatureRemoval): SignatureRemoval | null {
  return detail.signatures.length > 0 ? detail : null;
}

/**
 * `next` is what an op produced from `previous` (null for a new document).
 * Returns the bytes to keep: `next` itself when it holds no signature.
 * `unlocked` says the change was decrypting the file to open it, not an edit.
 */
export async function settleSignatures(
  next: Uint8Array,
  previous: Uint8Array | null,
  unlocked = false
): Promise<Uint8Array> {
  const result = await removeSignatures(next);
  const removal = removalOf(unlocked ? { ...result.detail, unlocked } : result.detail);
  // Once removed, later edits still descend from a document that was signed.
  // And bytes settled once are not asked twice: a redaction settles them before it proves them.
  const ancestor = previous ?? next;
  const earlier = known.get(ancestor)?.removed ?? null;
  known.set(result.bytes, { signatures: [], removed: removal ?? earlier });
  return result.bytes;
}
