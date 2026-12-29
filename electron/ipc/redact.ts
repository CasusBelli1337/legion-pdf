// #seam:ipc-contract
/**
 * LANE E (redaction) — owned by the redaction agent.
 * Apply DESTROYS content: rasterize the affected pages, burn the boxes in, and
 * rebuild. The verify pass must re-read the saved bytes and prove the MARKED
 * copies are gone before the result is ever presented as a success.
 *
 * Two rules this file exists to keep:
 *   - Nothing unverified escapes. `applyRedactions` throws on a failed proof,
 *     and the second pass (after an optional re-OCR) is asserted here as well.
 *     There is no path from a failed verification to an adopted document.
 *   - The source file is never touched. The output is adopted as a NEW store
 *     document with no path on disk, so the only way to keep it is Save As.
 */

import { randomUUID } from 'node:crypto';
import { closeDrawing, forgetDrawing } from '../services/hidden-render';
import { IPC } from '@shared/ipc';
import type {
  OpResult,
  ProgressEvent,
  RedactReportRequest,
  RedactRequest,
  RedactVerifyResult,
} from '@shared/types';
import {
  applyRedactions,
  assertVerified,
  historyHits,
  verifyRedaction,
  proveSavedBars,
  decodePng,
  PHASE_VERIFY,
} from '@core/redact';
import type { RedactPorts, RedactProgress, RedactionOutcome } from '@core/redact';
import type { IpcContext } from './context';
import { handle } from './guard';
import { CHANGED_SINCE_ASKED } from '@shared/redaction-count';
import { maskTermTokens } from '@shared/mask-terms';
import { cannotRedactMessage } from '@shared/size-limits';
import { handleSaveReport } from './redact-report';
import { refuseStaleMarks } from '../services/page-ledger';
import { settleSignatures } from '../services/signed-docs';
import { reOcrBurnedPages } from './redact-reocr';
import type { ReadBack } from '../services/ocr';
import { EmptyOcrPageError } from '@core/ocr';
import { pagesPhrase } from '@shared/page-phrase';

/** Suffix that tells the attorney at a glance which tab is the redacted one. */
export function redactedFileName(fileName: string): string {
  return `${fileName.replace(/\.pdf$/i, '')} (redacted).pdf`;
}

function reporter(context: IpcContext, docId: string): RedactProgress {
  return (phase, current, total, message) => {
    const event: ProgressEvent =
      message === undefined
        ? { docId, phase, current, total }
        : { docId, phase, current, total, message };
    context.emitProgress(IPC.redact.progress, event);
  };
}

async function rasterizeThrough(
  context: IpcContext,
  docId: string,
  page: number,
  dpi: number,
  redaction: string
) {
  // Without note icons: the raster becomes the page for good, and a note is not
  // page content. Notes are carried over as notes instead (core/redact).
  const response = await context.requestRaster({
    docId,
    page,
    dpi,
    annotations: 'no-notes',
    redaction,
  });
  if (response.png === null || response.png.byteLength === 0) {
    throw new Error(`Page ${page} could not be photographed, so it was not redacted.`);
  }
  return { ...response, png: response.png };
}

/**
 * Re-OCR writes brand new text onto the rebuilt pages, so the proof has to be
 * repeated against the bytes the user will actually receive. The targets are
 * the ones counted from the SOURCE before the burn — the only numbers that can
 * still say how many copies were supposed to disappear.
 */
async function verifyAgainAfterOcr(
  bytes: Uint8Array,
  outcome: RedactionOutcome
): Promise<RedactVerifyResult> {
  const result = await verifyRedaction({
    bytes,
    targets: outcome.targets,
    pagesRebuilt: outcome.plan.pages,
    expectNoTextOnRebuiltPages: false,
    instancesDestroyed: outcome.plan.instanceCount,
    allowedCarriers: outcome.allowedCarriers,
  });
  assertVerified(result, outcome.allowedCarriers);
  return { ...result, carryOver: outcome.result.detail.carryOver };
}

/**
 * Redaction always produces a WHOLE NEW document. It is adopted into the store
 * (`adopt`) and its id travels back in the receipt, so the renderer opens the tab
 * with a plain read by id — the same shape combine, split, and extract use.
 * Adoption happens only after verification has passed; what the proof draws
 * from is a drawing, never a document anyone could save.
 *
 * Open once per write. The proof closes this temporary store entry even on a failed draw. */
function savedRenderer(context: IpcContext): RedactPorts['render'] {
  return {
    open: async (bytes) => {
      const { id } = await context.store.openDrawing(bytes, 'redaction-proof.pdf', true);
      return {
        picture: async (page, dpi, annotations) => {
          const { png, ...image } = await context.requestRaster({
            docId: id,
            page,
            dpi,
            annotations,
            redaction: id,
          });
          if (!png) throw new Error(`Page ${page} could not be drawn.`);
          const decoded = decodePng(png);
          if (decoded.widthPx !== image.widthPx || decoded.heightPx !== image.heightPx)
            throw new Error(`Page ${page} came back at the wrong size.`);
          return { ...image, ...decoded };
        },
        close: async () => closeDrawing(context, id),
      };
    },
  };
}

/**
 * The redacted copy's name never carries a word of a redacted term – a file
 * name travels further than any page – and the report says when it was
 * changed, so the attorney is warned before the file is saved anywhere.
 */
async function adopt(
  context: IpcContext,
  bytes: Uint8Array,
  fileName: string,
  receipt: RedactVerifyResult,
  current: () => void
): Promise<RedactVerifyResult> {
  const terms = receipt.terms.map((term) => term.text);
  const safeName = maskTermTokens(fileName, terms);
  current();
  const session = await context.store.adopt(bytes, redactedFileName(safeName), (saved) => {
    current();
    if (saved !== bytes)
      throw new Error('The verified copy changed, so the redaction was stopped.');
  });
  const carryOver = receipt.carryOver;
  if (safeName === fileName || carryOver === undefined) return { ...receipt, docId: session.id };
  const renamed = `The original file name – it contains a redacted name; the copy is named "${session.fileName}"`;
  return {
    ...receipt,
    docId: session.id,
    carryOver: { ...carryOver, notCarried: [...carryOver.notCarried, renamed] },
  };
}

/** Said in the report when some redacted pages, or all of them, stay pictures. */
export function notSearchableLine(pagesWithoutWords: readonly number[] | 'all'): string {
  if (pagesWithoutWords === 'all') {
    return 'Searchable text on the redacted pages – text recognition found no words left to read, so they are pictures only';
  }
  const pages = pagesPhrase(pagesWithoutWords);
  return `Searchable text on ${pages} – text recognition found no words left to read there`;
}

function withNotSearchable(
  receipt: RedactVerifyResult,
  pagesWithoutWords: readonly number[] | 'all'
): RedactVerifyResult {
  const { carryOver } = receipt;
  if (carryOver === undefined || pagesWithoutWords.length === 0) return receipt;
  const notCarried = [...carryOver.notCarried, notSearchableLine(pagesWithoutWords)];
  return { ...receipt, carryOver: { ...carryOver, notCarried } };
}

function causedByEmptyPage(error: unknown): boolean {
  for (let at = error; at instanceof Error; at = at.cause) {
    if (at instanceof EmptyOcrPageError || at.name === 'EmptyOcrPageError') return true;
  }
  return false;
}

/** The re-OCR'd document, or null when the redacted pages hold no words at all. */
async function searchableOrNull(
  context: IpcContext,
  docId: string,
  outcome: RedactionOutcome,
  dpi: number
): Promise<ReadBack | null> {
  const { burned, result } = outcome;
  try {
    const readBack = await reOcrBurnedPages(context, docId, result.bytes, burned, dpi);
    return readBack.pagesWithoutWords.length === burned.length ? null : readBack;
  } catch (error) {
    if (causedByEmptyPage(error)) return null;
    throw error;
  }
}

/**
 * A marked page too large to draw cannot be rebuilt, so its marks cannot be
 * destroyed. The redaction is refused before any page is touched, naming the
 * pages – never a run that fails on a raster halfway, or a receipt that
 * proves less than was marked.
 */
export function refuseUndrawableMarks(
  boxes: readonly { page: number }[],
  tooLarge: readonly number[]
): void {
  const refused = new Set(tooLarge);
  const marked = [...new Set(boxes.map((box) => box.page))].filter((page) => refused.has(page));
  if (marked.length > 0) throw new Error(cannotRedactMessage(marked.sort((a, b) => a - b)));
}

/** Every picture of one run is of one version; a change in between stops it. */
function photographer(
  context: IpcContext,
  docId: string,
  current: () => void
): RedactPorts['rasterize'] {
  const version = randomUUID();
  return async (page, dpi) => {
    current();
    const photo = await rasterizeThrough(context, docId, page, dpi, version);
    current();
    return photo;
  };
}

async function handleApply(
  context: IpcContext,
  docId: string,
  { revision, ...options }: RedactRequest
): Promise<OpResult<RedactVerifyResult>> {
  const { fileName, ...session } = context.store.session(docId);
  if (session.revision !== revision) throw new Error(CHANGED_SINCE_ASKED);
  refuseStaleMarks(context.store.steps(docId), options.boxes);
  refuseUndrawableMarks(options.boxes, session.pagesTooLargeToDraw ?? []);
  const render = savedRenderer(context);
  const onProgress = reporter(context, docId);
  const current = checkVersion(context, docId);
  let outcome: RedactionOutcome;
  try {
    outcome = await applyRedactions(context.store.bytes(docId), options, {
      rasterize: photographer(context, docId, current),
      render,
      settle: (made) => settleSignatures(made, null),
      onProgress,
    });
  } finally {
    forgetDrawing(context, docId);
    current();
  }
  const searchable = options.reOcr
    ? await searchableOrNull(context, docId, outcome, options.dpi)
    : null;
  current();
  if (!searchable) {
    const { result } = outcome;
    const receipt = options.reOcr ? withNotSearchable(result.detail, 'all') : result.detail;
    return { ...result, detail: await adopt(context, result.bytes, fileName, receipt, current) };
  }
  const { pagesWithoutWords } = searchable;
  const bytes = await settleSignatures(searchable.bytes, outcome.result.bytes);
  await proveSavedBars(bytes, outcome.plan, outcome.frames, render, (current, total) =>
    onProgress(PHASE_VERIFY, current, total)
  );
  const receipt = withNotSearchable(await verifyAgainAfterOcr(bytes, outcome), pagesWithoutWords);
  return {
    bytes,
    pagesIn: outcome.result.pagesIn,
    pagesOut: outcome.result.pagesOut,
    detail: await adopt(context, bytes, fileName, receipt, current),
  };
}

/**
 * The standalone check the panel offers on any open document: prove these
 * strings are absent. It rebuilds nothing, so it destroys nothing.
 *
 * Nothing was marked here, so this is the ABSOLUTE question rather than the
 * instance-scoped one — a target with zero marked instances must not appear in
 * the document at all.
 */
async function handleVerify(
  context: IpcContext,
  docId: string,
  strings: string[]
): Promise<RedactVerifyResult> {
  const bytes = context.store.bytes(docId);
  const result = await verifyRedaction({
    bytes,
    targets: strings.map((text) => ({ text, occurrencesBefore: 0, markedInstances: 0 })),
    pagesRebuilt: [],
    expectNoTextOnRebuiltPages: false,
    instancesDestroyed: 0,
  });
  // An earlier saved version is a carrier too: the census only sees the latest.
  const history = await historyHits(bytes, strings);
  if (history.length === 0) return result;
  return { ...result, verified: false, carriers: [...(result.carriers ?? []), ...history] };
}

export function registerRedactHandlers(context: IpcContext): void {
  handle(IPC.redact.apply, (_event, docId: string, options: RedactRequest) =>
    handleApply(context, docId, options)
  );

  handle(IPC.redact.verify, (_event, docId: string, strings: string[]) =>
    handleVerify(context, docId, strings)
  );

  handle(IPC.redact.saveReport, (_event, request: RedactReportRequest) =>
    handleSaveReport(context, request)
  );
}

function checkVersion(context: IpcContext, docId: string) {
  const isCurrent = context.store.currentVersion(docId);
  return () => {
    if (!isCurrent())
      throw new Error(
        'The document changed while it was being redacted. Nothing was changed. Try again.'
      );
  };
}
