/**
 * Why Send for signature is off. Pure, and apart from the panel's views so it
 * tests without the stamps barrel (which drags pdf.js in).
 */

import type { EsignServiceStatus } from '@shared/types';
import type { RequestField, RequestSigner } from './request-store';

/**
 * No account, or nothing to send yet; null when it can go. A status still in
 * flight (null) does not block: main refuses a send without a key anyway.
 */
export function sendBlocker(
  service: EsignServiceStatus | null,
  signers: readonly RequestSigner[],
  fields: readonly RequestField[]
): string | null {
  if (service !== null && !service.configured) {
    return 'Sending needs a Legion Sign account – enter its API key under Settings.';
  }
  if (signers.length === 0) return 'Add a signer first, under Signers.';
  if (fields.length === 0)
    return 'Place at least one field for a signer first, under Place fields.';
  return null;
}
