/**
 * LANE E — keeping a redacted document searchable, without ever un-redacting it.
 *
 * The text layer is written from the BURNED rasters that were just embedded,
 * never from a fresh render of the original page (services/ocr/burned-pages.ts).
 * That is the whole guarantee: the pixels under a mark were destroyed before
 * Tesseract is started, so the words it reports cannot include the ones that
 * were there. No raster round-trip to the renderer happens here either — the
 * pixels are already in hand.
 */

import { existsSync } from 'node:fs';
import { app } from 'electron';
import { IPC } from '@shared/ipc';
import type { BurnedPage } from '@core/redact';
import { devOverride } from '../services/dev-overrides';
import { measureMachine, readBurnedPages, resolveTesseract } from '../services/ocr';
import type { ReadBack, TesseractLocation } from '../services/ocr';
import type { IpcContext } from './context';

function locateTesseract(): TesseractLocation {
  return resolveTesseract({
    platform: process.platform,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: app.getAppPath(),
    envPath: devOverride('LIBRARIUS_TESSERACT_PATH'),
    exists: existsSync,
  });
}

/**
 * Write a text layer over the rebuilt pages. Any failure takes the whole
 * redaction down rather than handing back a half-finished document — the
 * message names the way out.
 */
export async function reOcrBurnedPages(
  context: IpcContext,
  docId: string,
  bytes: Uint8Array,
  burned: readonly BurnedPage[],
  dpi: number
): Promise<ReadBack> {
  try {
    return await readBurnedPages(
      {
        emitProgress: (progress) => context.emitProgress(IPC.redact.progress, progress),
        locate: locateTesseract,
        measureMachine,
        tempRoot: app.getPath('temp'),
      },
      { docId, bytes, burned, dpi }
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      'The pages were redacted, but making them searchable again failed, so nothing was ' +
        `saved. Try again with "Keep the redacted pages searchable" turned off. (${reason})`,
      { cause: error }
    );
  }
}
