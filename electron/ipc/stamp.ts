// #seam:ipc-contract
/**
 * LANE C (stamps) — every `stamp:*` channel, wired to the pure functions in
 * core/stamps over the doc store's bytes. This file holds no PDF logic: it
 * reads bytes, calls core, swaps the store's copy on success (which marks the
 * document dirty), and streams page-level progress to the UI.
 *
 * The signature library is the one piece of state a stamp handler owns; it
 * lives in userData and is managed by ./stamp-signatures.
 */

import { app } from 'electron';
import { join } from 'node:path';
import { IPC } from '@shared/ipc';
import { pagesThenWriting } from '@shared/progress';
import type {
  BatesDetail,
  BatesOptions,
  ExhibitDetail,
  ExhibitOptions,
  HighlightOptions,
  OpResult,
  PageNumberDetail,
  PageNumberOptions,
  SignatureAsset,
  SignaturePlacement,
  PageMap,
  SlipSheetOptions,
  TextBoxOptions,
  WatermarkOptions,
  WhiteoutDetail,
  WhiteoutOptions,
} from '@shared/types';
import { insertedPagesMap } from '@core/ops';
import type { ProgressReporter } from '@core/ops';
import {
  addTextBox,
  applyBates,
  applyExhibitStamp,
  applyHighlight,
  applyPageNumbers,
  applyWatermark,
  applyWhiteout,
  formatDateStamp,
  insertSlipSheet,
  placeSignature,
} from '@core/stamps';
import type { IpcContext } from './context';
import { handle } from './guard';
import { ADDS_ONLY, type Touched } from '../services/page-ledger';
import { SignatureLibrary } from './stamp-signatures';

/** Where the attorney's scanned signatures live. */
export const SIGNATURE_DIRECTORY = 'signatures';

/**
 * #seam:label-undo-tag — the op tags the exhibit panel rolls its label back on.
 * The renderer cannot import this file (main-process module), so the two sides
 * are bound by these exact strings; `src/features/stamps/exhibit-form.ts` reads
 * them and its test fails if either side drifts.
 */
export const EXHIBIT_TAG = 'exhibit:';
export const SLIP_SHEET_TAG = 'slipsheet:';
/** A Bates run's tag carries the numbers it used, so undo can take them out of its history. */
export const BATES_TAG = 'bates:';
/** The tag every highlight carries, so undo can say what it stepped over. */
export const HIGHLIGHT_TAG = 'highlight';

/** Page by page, then "Writing the file…" while the result is saved and checked. */
function reporter(context: IpcContext, docId: string, phase: string): ProgressReporter {
  return pagesThenWriting((event) => context.emitProgress(IPC.stamp.progress, event), docId, phase);
}

/**
 * Swaps the store's bytes for the op's output; the store marks it dirty. An op
 * that passes a `tag` gets it back from the undo/redo that steps over this
 * change, which is how the exhibit panel walks its label back with the bytes.
 *
 * Everything in this file only adds to a page, so redaction marks on it stay –
 * all but a whiteout, which can delete text and says so.
 */
async function keep<T>(
  context: IpcContext,
  docId: string,
  result: OpResult<T>,
  tag?: string,
  pageMap?: PageMap,
  touched: Touched = ADDS_ONLY
): Promise<OpResult<T>> {
  await context.store.setBytes(docId, result.bytes, tag, undefined, pageMap, touched);
  return result;
}

function batesTag(options: BatesOptions, applied: number): string {
  const { prefix, startNumber: first } = options;
  const run = { prefix, suffix: options.suffix ?? '', first, last: first + applied - 1 };
  return `${BATES_TAG}${JSON.stringify(run)}`;
}

function registerNumberingHandlers(context: IpcContext): void {
  handle(
    IPC.stamp.bates,
    async (_event, docId: string, options: BatesOptions): Promise<OpResult<BatesDetail>> => {
      const result = await applyBates(
        context.store.bytes(docId),
        options,
        reporter(context, docId, 'Stamping Bates numbers')
      );
      return keep(context, docId, result, batesTag(options, result.detail.batesApplied.length));
    }
  );

  handle(
    IPC.stamp.pageNumbers,
    async (
      _event,
      docId: string,
      options: PageNumberOptions
    ): Promise<OpResult<PageNumberDetail>> =>
      keep(
        context,
        docId,
        await applyPageNumbers(
          context.store.bytes(docId),
          options,
          reporter(context, docId, 'Adding page numbers')
        )
      )
  );
}

function registerMarkHandlers(context: IpcContext): void {
  handle(
    IPC.stamp.exhibit,
    async (_event, docId: string, options: ExhibitOptions): Promise<OpResult<ExhibitDetail>> => {
      const result = await applyExhibitStamp(
        context.store.bytes(docId),
        options,
        reporter(context, docId, 'Stamping exhibits')
      );
      const applied = result.detail.labelsApplied[0] ?? options.label.trim();
      return keep(context, docId, result, `${EXHIBIT_TAG}${applied}`);
    }
  );

  handle(
    IPC.stamp.watermark,
    async (_event, docId: string, options: WatermarkOptions): Promise<OpResult> =>
      keep(
        context,
        docId,
        await applyWatermark(
          context.store.bytes(docId),
          options,
          reporter(context, docId, 'Applying the watermark')
        )
      )
  );

  handle(
    IPC.stamp.slipSheet,
    async (_event, docId: string, options: SlipSheetOptions): Promise<OpResult> => {
      const result = await insertSlipSheet(context.store.bytes(docId), options);
      // The sheet takes a page number: everything from there on moves down (`#seam:page-moves`).
      const moved = insertedPagesMap(result.pagesIn, options.atPage, 1);
      return keep(context, docId, result, `${SLIP_SHEET_TAG}${options.label.trim()}`, moved);
    }
  );

  handle(
    IPC.stamp.highlight,
    async (_event, docId: string, options: HighlightOptions): Promise<OpResult> =>
      keep(context, docId, await applyHighlight(context.store.bytes(docId), options), HIGHLIGHT_TAG)
  );
}

function registerTextHandlers(context: IpcContext): void {
  handle(
    IPC.stamp.textBox,
    async (_event, docId: string, options: TextBoxOptions): Promise<OpResult> =>
      keep(context, docId, await addTextBox(context.store.bytes(docId), options))
  );

  handle(
    IPC.stamp.whiteout,
    async (_event, docId: string, options: WhiteoutOptions): Promise<OpResult<WhiteoutDetail>> =>
      keep(
        context,
        docId,
        await applyWhiteout(context.store.bytes(docId), options),
        undefined,
        undefined,
        [options.page]
      )
  );
}

async function applyPlacement(
  context: IpcContext,
  library: SignatureLibrary,
  docId: string,
  placement: SignaturePlacement
): Promise<OpResult> {
  const png = await library.bytesOf(placement.signatureId);
  const result = await placeSignature(context.store.bytes(docId), {
    page: placement.page,
    png,
    at: placement.at,
    widthPt: placement.widthPt,
    heightPt: placement.heightPt,
    ...(placement.withDate ? { dateText: formatDateStamp(new Date(), placement.dateFormat) } : {}),
  });
  return keep(context, docId, result);
}

function registerSignatureHandlers(context: IpcContext, library: SignatureLibrary): void {
  handle(IPC.stamp.signatureList, (): Promise<SignatureAsset[]> => library.listWithThumbnails());

  // Bytes, never a path: an imported file is read by the page that was handed
  // it, so there is no channel through which the renderer names a file to read.
  handle(
    IPC.stamp.signatureAddBytes,
    (_event, data: Uint8Array, label: string): Promise<SignatureAsset> =>
      library.addBytes(data, label)
  );

  handle(IPC.stamp.signatureRemove, (_event, signatureId: string): Promise<SignatureAsset[]> =>
    library.remove(signatureId)
  );

  handle(
    IPC.stamp.signaturePlace,
    (_event, docId: string, placement: SignaturePlacement): Promise<OpResult> =>
      applyPlacement(context, library, docId, placement)
  );
}

export function registerStampHandlers(context: IpcContext): void {
  const library = new SignatureLibrary(join(app.getPath('userData'), SIGNATURE_DIRECTORY));
  registerNumberingHandlers(context);
  registerMarkHandlers(context);
  registerTextHandlers(context);
  registerSignatureHandlers(context, library);
}
