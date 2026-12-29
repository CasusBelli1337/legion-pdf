/**
 * One redaction run, as a plain async function.
 *
 * It lives outside the hook because there are two callers now: the panel button
 * (fire and forget — the panel watches the run in the store) and the save-time
 * gate, which must AWAIT the result to know the redacted document's id before it
 * can route that document into Save As.
 *
 * The main process has already proved destruction twice by the time this
 * resolves. The renderer runs one more proof with pdfjs (pdfjs-proof.ts) before
 * the tab is ever shown, because pdfjs is the only reader in the app that maps
 * glyphs back to letters AND knows where on the page they sit — so it can ask
 * whether anything is readable inside the rectangles that were marked. If that
 * proof fails, the adopted document is thrown away and the attorney gets a loud
 * error — never a receipt.
 */

import type { RedactVerifyResult, RedactionBox } from '@shared/types';
import { CHANGED_SINCE_ASKED } from '@shared/redaction-count';
import { refresh } from '@renderer/app/document-work';
import { useAppStore } from '@renderer/app/store';
import { LONG_JOBS, clearedForLongJob, pageCountOf } from '@renderer/features/organize/long-job';
import { noteWhatStayedBehind } from './left-behind';
import { failureText } from './redact-messages';
import type { RedactionFindings } from './redact-messages';
import { isClean, proveWithPdfjs } from './pdfjs-proof';
import { useRedactionStore } from './redaction-store';
import { discardRedactedDocument, openRedactedDocument } from './redacted-document';
import { describeError } from '@renderer/lib/describe-error';

/** 300 DPI is the production default: legible print, and what Tesseract likes. */
export const REDACT_DPI = 300;

export interface ApplyRequest {
  boxes: RedactionBox[];
  /** The version `boxes` were drawn on (marked-version.ts). */
  revision: number | undefined;
  verifyStrings: string[];
  reOcr: boolean;
  /** Keep comments, links and attachments that quote a term. Default: remove them. */
  keepQuotingComments?: boolean;
}

interface Outcome {
  bytes: Uint8Array;
  receipt: RedactVerifyResult;
}

/**
 * How a run ended. A stop (Cancel on the long-document heads-up) is kept apart
 * from a failure, so the save or print that asked for the run can say "Stopped"
 * instead of "could not be applied".
 */
export type RunEnd =
  | { readonly kind: 'applied'; readonly redactedId: string }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'not-applied' };

const STOPPED: RunEnd = { kind: 'stopped' };
const NOT_APPLIED: RunEnd = { kind: 'not-applied' };

/**
 * What survived, from whichever gate spoke last. A receipt that already failed
 * is not re-examined: its own findings are the answer, and re-reading bytes the
 * main process has refused would only risk softening them.
 */
async function findingsFor(outcome: Outcome, request: ApplyRequest): Promise<RedactionFindings> {
  if (!outcome.receipt.verified) {
    return {
      survivingStrings: outcome.receipt.survivingStrings,
      textInMarkedAreas: [],
      pagesStillCarryingText: outcome.receipt.pagesStillCarryingText ?? [],
    };
  }
  return proveWithPdfjs({
    bytes: outcome.bytes,
    pages: outcome.receipt.pagesRebuilt,
    areas: request.boxes.map(({ page, rect, sourceMatch }) => ({
      page,
      rect,
      text: sourceMatch?.text,
    })),
    expectNoText: !request.reOcr,
  });
}

/** The renderer's own gate. Throws rather than let an unproven tab open. */
async function acceptOrDiscard(
  outcome: Outcome,
  request: ApplyRequest,
  sourceId: string,
  resultDocId: string | null
): Promise<void> {
  const findings = await findingsFor(outcome, request);

  if (isClean(findings)) {
    if (resultDocId !== null) {
      await openRedactedDocument(resultDocId, outcome.bytes, request.boxes, sourceId);
    }
    return;
  }
  if (resultDocId !== null) await discardRedactedDocument(resultDocId);
  throw new Error(failureText(findings));
}

/**
 * Destroys the marked content of `docId` and opens the result in its own tab.
 * Resolves with the REDACTED document's id, 'stopped' when the attorney
 * cancelled before anything ran, or 'not-applied' – a failure is recorded on
 * the run (and shown by the panel), never thrown at a caller who might mistake
 * it for a save that can continue. Every page is rebuilt and re-read, so a long
 * document says so first; `onStart` runs once the attorney has gone on, as the
 * work begins.
 */
export async function applyRedaction(
  docId: string,
  request: ApplyRequest,
  onStart?: () => void
): Promise<RunEnd> {
  if (request.boxes.length === 0) return NOT_APPLIED;
  if (!(await clearedForLongJob(docId, pageCountOf(docId), LONG_JOBS.redaction))) return STOPPED;
  onStart?.();
  useRedactionStore.getState().startRun(docId);
  useAppStore.getState().setBusy('Redacting');
  try {
    if (request.revision === undefined) throw new Error(CHANGED_SINCE_ASKED);
    const result = await window.librarius.redact.apply(docId, {
      boxes: request.boxes,
      revision: request.revision,
      dpi: REDACT_DPI,
      reOcr: request.reOcr,
      verifyStrings: request.verifyStrings,
      keepQuotingComments: request.keepQuotingComments === true,
    });
    // Recorded BEFORE the tab opens: activating the new document resets the
    // panel's document-scoped state, and the run has to be recognised as
    // belonging to it or the receipt would be dropped on the way in.
    const resultDocId = result.detail.docId ?? null;
    if (resultDocId !== null) useRedactionStore.getState().noteResultDocument(resultDocId);
    const outcome = { bytes: result.bytes, receipt: result.detail };
    await acceptOrDiscard(outcome, request, docId, resultDocId);
    useRedactionStore.getState().finishRun(result.detail, docId);
    if (resultDocId !== null) noteWhatStayedBehind(docId, resultDocId);
    return resultDocId === null ? NOT_APPLIED : { kind: 'applied', redactedId: resultDocId };
  } catch (error) {
    useRedactionStore.getState().failRun(describeError(error));
    // A change that failed half way leaves the window behind main, and every retry refused.
    await refresh(docId).catch(() => undefined);
    return NOT_APPLIED;
  } finally {
    useAppStore.getState().setBusy(null);
  }
}
