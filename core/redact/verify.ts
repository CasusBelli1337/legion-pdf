/**
 * The verification pass — the reason this feature can be trusted.
 *
 * It runs against the SAVED OUTPUT BYTES, re-opened from scratch, never against
 * the document object the burn step built. Two independent gates have to agree:
 *
 *   1. Page silence. Every rebuilt page is re-read from its own content streams
 *      and must show ZERO characters, because a page rebuilt from a raster draws
 *      one image and nothing else. That is a region proof by construction: if
 *      the whole page is silent, so is every marked rectangle on it. (When the
 *      user asked to keep the document searchable, a fresh text layer is written
 *      back on afterwards, so this gate is switched off for that second pass and
 *      the count check below carries it.)
 *   2. Instance accounting. Redaction destroys what was MARKED. So each term is
 *      counted in the source and counted again in the output, and at least as
 *      many copies must have vanished as the attorney marked. Copies elsewhere
 *      in the document were never part of the request: leaving them standing is
 *      the correct outcome, and failing the run over them would tell an attorney
 *      their marked text survived when it did not. A term nobody marked keeps
 *      the absolute rule — prove it is not there at all.
 *
 * A pass with nothing to check is a failure, not a pass: `verifyRedaction`
 * throws rather than certify a document against zero assertions.
 */

import { PDFDocument } from 'pdf-lib';
import type { RedactVerifyResult, TextCarrierHit, TextCarrierKind } from '@shared/types';
import { strayPageCount } from '@core/ops';
import { findTermCarriers } from './carriers';
import { RedactionNotVerifiedError } from './types';
import { checkTerms } from './verify-terms';
import type { VerifyTarget } from './verify-terms';

export { censusOf } from './verify-terms';
export type { VerifyTarget } from './verify-terms';
import { shownCharactersOn } from './page-content';

export interface VerifyRequest {
  /** The saved output. Re-opened here; never the in-memory document. */
  bytes: Uint8Array;
  /** The terms to account for. */
  targets: readonly VerifyTarget[];
  /** 1-based pages the burn rebuilt. */
  pagesRebuilt: readonly number[];
  /**
   * True while the rebuilt pages are still pure images. Set false only for the
   * second pass, after a text layer has deliberately been written back on.
   */
  expectNoTextOnRebuiltPages: boolean;
  /** Marks destroyed, for the receipt. */
  instancesDestroyed: number;
  /**
   * Places outside the page text where a term MAY still be read: form fields
   * on kept pages (visible, like page text), and comments the attorney chose
   * to keep. Any other carrier that still quotes a term fails the proof.
   * Omitted means none are allowed — the absolute question.
   */
  allowedCarriers?: ReadonlySet<TextCarrierKind>;
}

/**
 * The carriers a redaction allows to keep quoting a term: none, unless the
 * attorney chose to keep the comments, links and attachments that quote it.
 * A form field that shows the term is never allowed: search cannot find it,
 * so the attorney would believe it gone. The refusal says to mark it too.
 */
export function allowedCarriersFor(keepQuotingComments: boolean): ReadonlySet<TextCarrierKind> {
  const kinds: TextCarrierKind[] = keepQuotingComments ? ['comment', 'link', 'attachment'] : [];
  return new Set(kinds);
}

function disallowed(
  carriers: readonly TextCarrierHit[],
  allowed: ReadonlySet<TextCarrierKind> = new Set()
): TextCarrierHit[] {
  return carriers.filter((hit) => !allowed.has(hit.kind));
}

/** Rebuilt pages that still draw text — a page that is not really an image. */
function textCarryingPages(document: PDFDocument, request: VerifyRequest): number[] {
  if (!request.expectNoTextOnRebuiltPages) return [];
  return request.pagesRebuilt.filter((page) => shownCharactersOn(document, page) > 0);
}

/**
 * Rebuilt pages are always something to check — the page-tree and carrier
 * checks run on them even after a text layer is written back — so only a
 * request with no term and no rebuilt page is a request to prove nothing.
 */
function assertSomethingToCheck(request: VerifyRequest): void {
  const checks = request.targets.length + request.pagesRebuilt.length;
  if (checks === 0) {
    throw new Error(
      'Verification was asked to prove nothing – refusing to certify a redaction it did not check.'
    );
  }
}

/**
 * Prove the MARKED content is gone from `bytes`. Never throws on a failed
 * proof: it reports `verified: false` with the terms that survived so the caller
 * can refuse the document. It throws only when it could not run a real check.
 */
export async function verifyRedaction(request: VerifyRequest): Promise<RedactVerifyResult> {
  if (request.bytes.byteLength === 0) {
    throw new Error('Verification was handed an empty document.');
  }
  assertSomethingToCheck(request);
  const document = await PDFDocument.load(request.bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  for (const page of request.pagesRebuilt) {
    if (page < 1 || page > document.getPageCount()) {
      throw new RangeError(
        `Verification was told page ${page} was rebuilt, but the output has ` +
          `${document.getPageCount()} pages.`
      );
    }
  }
  const strays = strayPageCount(document);
  if (strays > 0) throw new RedactionNotVerifiedError([], [], [], strays);
  const findings = await checkTerms(request.bytes, document, request.targets);
  const pagesStillCarryingText = textCarryingPages(document, request);
  const survivingStrings = findings.filter((term) => !term.proved).map((term) => term.text);
  const carriers = findTermCarriers(
    document,
    request.targets.map((target) => target.text)
  );
  const failingCarriers = disallowed(carriers, request.allowedCarriers);
  return {
    verified:
      survivingStrings.length === 0 &&
      pagesStillCarryingText.length === 0 &&
      failingCarriers.length === 0,
    carriers,
    pagesRebuilt: [...request.pagesRebuilt],
    instancesDestroyed: request.instancesDestroyed,
    survivingStrings,
    pagesStillCarryingText,
    terms: findings.map(({ text, before, remaining, marked }) => ({
      text,
      before,
      remaining,
      marked,
    })),
  };
}

/**
 * The gate: anything unverified stops here and never reaches the user. Either
 * failure list being non-empty is a failure — `verified` is the single flag, and
 * this refuses to trust it alone.
 */
export function assertVerified(
  result: RedactVerifyResult,
  allowedCarriers?: ReadonlySet<TextCarrierKind>
): void {
  const pages = result.pagesStillCarryingText ?? [];
  const carriers = disallowed(result.carriers ?? [], allowedCarriers);
  const clean = result.survivingStrings.length === 0 && pages.length === 0 && carriers.length === 0;
  if (result.verified && clean) return;
  throw new RedactionNotVerifiedError(result.survivingStrings, pages, carriers);
}
