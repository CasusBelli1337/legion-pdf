/**
 * The one door PDF bytes pass through on their way in from disk. Encrypted
 * files (court forms above all) are decrypted here, once, so the doc store,
 * every core op, and the renderer only ever see bytes the whole engine can
 * parse. A file locked with a real user password refuses loudly instead.
 *
 * It is also where a file that is NOT a PDF becomes one. `readOpenableFile` is
 * what `file:open` and `ops:merge` call, so a .docx or a .png is converted on
 * the way in and every stage downstream still only ever handles PDF bytes.
 *
 * And it is a plain-error door (`shared/plain-errors.ts`): a missing, locked,
 * empty or not-really-a-PDF file leaves here as one sentence naming the file,
 * while Node's error code and the path are still in hand.
 */

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { decryptPdf, isEncrypted } from '@core/decrypt/qpdf';
import { isPdfPath } from '@shared/convert-inputs';
import type { FileContext } from '@shared/plain-errors';
import { PRODUCT_NAME } from '@shared/product';
import { pathGrants } from './path-grants';
import { plainFileError, withPlainFileErrors } from './plain-file-error';

const require = createRequire(import.meta.url);

let wasmBinary: Uint8Array | null = null;

/** The qpdf wasm ships inside node_modules, which the installer packages. */
async function qpdfWasm(): Promise<Uint8Array> {
  if (wasmBinary === null) {
    try {
      wasmBinary = new Uint8Array(await readFile(require.resolve('@jspawn/qpdf-wasm/qpdf.wasm')));
    } catch (error) {
      // Not the attorney's file's fault: without this, the door below would say it was missing.
      throw new Error(`${PRODUCT_NAME} is missing a part it needs to unlock PDFs – reinstall it.`, {
        cause: error,
      });
    }
  }
  return wasmBinary;
}

/** Decrypts encrypted bytes; hands unencrypted bytes back untouched. */
export async function normalizePdfBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (!isEncrypted(bytes)) return bytes;
  return decryptPdf(bytes, await qpdfWasm());
}

const PDF_HEADER = Buffer.from('%PDF-', 'latin1');

/**
 * Anything with no "%PDF-" anywhere in it is not a PDF, whatever its name says;
 * pdf-lib refuses it too, but without saying which file. Searched over the whole
 * file, so this is never stricter than the parser that follows.
 */
function assertLooksLikePdf(bytes: Uint8Array, context: FileContext): void {
  if (bytes.byteLength === 0) throw plainFileError('emptyFile', context);
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.indexOf(PDF_HEADER) < 0) throw plainFileError('notPdf', context);
}

/** A PDF as read for opening: its bytes, and whether they had to be decrypted. */
export interface IntakePdf {
  bytes: Uint8Array;
  /** True when the file on disk was encrypted, so these bytes are a rewrite of it. */
  decrypted: boolean;
}

/** Read a PDF off disk for opening, saying whether it had to be unlocked. */
export async function readPdfForOpen(filePath: string): Promise<IntakePdf> {
  const context: FileContext = { filePath, action: 'open' };
  // The last check before the disk: only a file the attorney chose is ever read.
  pathGrants.assertMayRead(filePath);
  return withPlainFileErrors(context, async () => {
    const raw = new Uint8Array(await readFile(filePath));
    // A dropped file is opened only as the content that was dropped: checked on these very bytes.
    pathGrants.assertDroppedContent(filePath, raw);
    assertLooksLikePdf(raw, context);
    const bytes = await normalizePdfBytes(raw);
    return { bytes, decrypted: bytes !== raw };
  });
}

/** Read a PDF off disk, decrypted and ready for every consumer downstream. */
export async function readPdfFile(filePath: string): Promise<Uint8Array> {
  return (await readPdfForOpen(filePath)).bytes;
}

/** A file Legion PDF can open, as PDF bytes plus what converting it had to say. */
export interface OpenableFile {
  bytes: Uint8Array;
  /** The conversion's receipt sentences (a web page's links that were not loaded); empty for a PDF. */
  notes: string[];
}

/**
 * PDF bytes for any file Legion PDF can open — a real PDF read straight off
 * disk, or anything else converted into one first.
 *
 * The convert service is imported lazily on purpose: it reaches Electron's
 * BrowserWindow and nativeImage for some formats, and the PDF path must stay
 * runnable (and unit-testable) in plain Node.
 */
export async function readOpenableFile(filePath: string): Promise<OpenableFile> {
  if (isPdfPath(filePath)) return { bytes: await readPdfFile(filePath), notes: [] };
  pathGrants.assertMayRead(filePath);
  return withPlainFileErrors({ filePath, action: 'open' }, async () => {
    const { convertToPdf } = await import('./convert');
    const { bytes, notes } = await convertToPdf(filePath);
    return { bytes, notes };
  });
}
