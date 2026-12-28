/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * What the verify suites (verify.test.ts, verify-refusals.test.ts) share: the
 * marked secret, a line of text that is never marked, and a target that no one
 * marked but the caller still requires to be gone.
 */

import type { VerifyTarget } from './verify';

export const SECRET = 'SSN 545-45-6789';
export const SURVIVOR = 'MUST-SURVIVE-REDACTION';

/** A term nobody marked: the caller demands it be absent outright. */
export function mustBeAbsent(text: string): VerifyTarget[] {
  return [{ text, occurrencesBefore: 0, markedInstances: 0 }];
}
