/**
 * Why an update was not installed, in words an attorney can act on. The
 * library's own message (a stack, a URL, a checksum) goes to the update log
 * only. A refused update DID download – it was checked and turned away – and
 * the sentence says so rather than blaming the network.
 */

import { platformWords } from '@shared/platform';

const NETWORK =
  'Legion PDF could not reach the download server. Check your internet connection and try again.';
const DAMAGED =
  'The update was downloaded but arrived damaged, so it was thrown away and nothing was ' +
  'installed. Try again.';
const NOT_SIGNED =
  "The update was downloaded but was not signed by Legion PDF's publisher, so nothing was " +
  'installed. Please tell whoever sent you Legion PDF.';
const MISSING =
  'The update is not on the download server any more. Try again later, or open the releases page.';
const DISK_FULL = 'There is not enough free disk space to download the update.';
const GENERIC = 'The download did not finish. Try again in a moment.';

/** Config over code: error code → sentence. */
const BY_CODE: Readonly<Record<string, string>> = {
  ERR_UPDATER_INVALID_SIGNATURE: NOT_SIGNED,
  ERR_CHECKSUM_MISMATCH: DAMAGED,
  ERR_STREAM_NOT_FINISHED: NETWORK,
  ERR_UPDATER_ASSET_NOT_FOUND: MISSING,
  ERR_UPDATER_RELEASE_NOT_FOUND: MISSING,
  ERR_UPDATER_CHANNEL_FILE_NOT_FOUND: MISSING,
  ENOTFOUND: NETWORK,
  EAI_AGAIN: NETWORK,
  ECONNREFUSED: NETWORK,
  ECONNRESET: NETWORK,
  ETIMEDOUT: NETWORK,
  ENETUNREACH: NETWORK,
  ENOSPC: DISK_FULL,
};

function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function downloadFailureText(error: unknown): string {
  const code = codeOf(error);
  if (code !== null && BY_CODE[code] !== undefined) return BY_CODE[code];
  // Chromium's network stack (Electron's net module) reports by message, not code.
  if (/net::ERR_/.test(describeError(error))) return NETWORK;
  return GENERIC;
}

export const INSTALL_FAILURE_TEXT = platformWords().installFailure;
