/**
 * The two streams pdf-lib unpacks by itself while it loads a file: object
 * streams (many objects packed into one) and cross-reference streams. Every
 * open passes through them before any of our code runs, so a hostile file can
 * pack one to unpack into gigabytes and exhaust memory at the open itself
 * (measured: 600 MB took the process to 1.1 GB before the file was even shown).
 *
 * pdf-lib offers no option for this, so its two parsers are handed a stream
 * that decodeCapped has already unpacked: the same bytes they would have made,
 * made natively and under the same ceiling as everything else. Installed once,
 * at start-up (electron/main.ts), for the whole process.
 *
 * pdf-lib swallows any error raised while it parses one object and keeps the
 * object as unreadable, so a refused stream would leave the document quietly
 * missing what it held. The refusal is therefore remembered against the
 * document being loaded, and the doors that load documents (countPages,
 * loadPdf) throw it with assertUnpackedWhole.
 */

import { PDFName, PDFObjectStreamParser, PDFRawStream, PDFXRefStreamParser } from 'pdf-lib';
import type { PDFContext, PDFDocument } from 'pdf-lib';
import { StreamTooLargeError, decodeCapped } from './decode-capped';

const refused = new WeakMap<PDFContext, StreamTooLargeError>();

/** The stream with its filters already undone, so the parser has nothing left to unpack. */
function unpacked(raw: PDFRawStream): PDFRawStream {
  try {
    const dict = raw.dict.clone();
    dict.delete(PDFName.of('Filter'));
    dict.delete(PDFName.of('DecodeParms'));
    return PDFRawStream.of(dict, decodeCapped(raw));
  } catch (error) {
    if (error instanceof StreamTooLargeError) refused.set(raw.dict.context, error);
    throw error;
  }
}

let installed = false;

/** Puts the size ceiling on pdf-lib's own parsing. Calling it again changes nothing. */
export function capParserStreams(): void {
  if (installed) return;
  installed = true;
  const objectStreams = PDFObjectStreamParser.forStream;
  const xrefStreams = PDFXRefStreamParser.forStream;
  PDFObjectStreamParser.forStream = (raw, shouldWaitForTick) =>
    objectStreams(unpacked(raw), shouldWaitForTick);
  PDFXRefStreamParser.forStream = (raw) => xrefStreams(unpacked(raw));
}

/** Throws the size refusal pdf-lib swallowed while loading `document`, if there was one. */
export function assertUnpackedWhole(document: PDFDocument): void {
  const refusal = refused.get(document.context);
  if (refusal !== undefined) throw refusal;
}
