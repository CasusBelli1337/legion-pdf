/**
 * How any failure is put into words for the attorney: one plain sentence,
 * never a stack trace and never Electron's IPC plumbing. The one place in the
 * renderer that strips "Error invoking remote method 'x:y': SomeError: …".
 */

import { isPlainSentence, plainFailure } from '@shared/plain-error-text';

const IPC_WRAPPER = /^Error invoking remote method '[^']+':\s*/;
const ERROR_NAME = /^[A-Za-z]*Error:\s*/;

/**
 * A file failure still in Node's or Chromium's words ("ENOENT: …",
 * "ERR_FILE_NOT_FOUND (-6) loading …") comes out in the plain-error table's
 * words; anything else loses only the plumbing.
 */
export function describeError(error: unknown): string {
  const plain = plainFailure(error);
  if (plain !== null) return plain.sentence;
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(IPC_WRAPPER, '').replace(ERROR_NAME, '').trim();
}

/**
 * "Could not save: …" for a failure in the app's own words. A plain-error
 * table sentence already says what happened to which file and what to do, so
 * it stands alone: a prefix would only name the file twice.
 */
export function describeFailure(prefix: string, error: unknown): string {
  const sentence = describeError(error);
  return isPlainSentence(sentence) ? sentence : `${prefix} ${sentence}`;
}
