/**
 * Decoding streams for inspection — never for writing. Every standard filter
 * pdf-lib knows (Flate, LZW, ASCII85, ASCIIHex, RunLength) is undone, so a word
 * hidden behind an unusual filter is still a word. A stream that cannot be
 * decoded is reported as undecodable rather than treated as empty.
 */

import { PDFArray, PDFFlateStream, PDFRawStream, PDFStream } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import { decodeCapped, throwIfTooLarge } from '../streams/decode-capped';

/**
 * The decoded bytes of a stream, or null when its filters are not ones pdf-lib
 * can undo. A stream pdf-lib built in memory (a page drawn on, an appearance
 * made, before saving) is read from its operators: its stored bytes are
 * already compressed. One that unpacks past the size limit is not null but a
 * StreamTooLargeError, which stops the operation.
 */
export function decodedStream(stream: PDFStream): Uint8Array | null {
  try {
    if (stream instanceof PDFFlateStream) return stream.getUnencodedContents();
    if (!(stream instanceof PDFRawStream)) return stream.getContents();
    return decodeCapped(stream);
  } catch (error) {
    throwIfTooLarge(error);
    return null;
  }
}

/** Every decodable content stream of one page. */
export function pageContentStreams(page: PDFPage): Uint8Array[] {
  const contents = page.node.Contents();
  const streams: PDFStream[] =
    contents instanceof PDFStream
      ? [contents]
      : contents instanceof PDFArray
        ? contents
            .asArray()
            .map((entry) => page.doc.context.lookup(entry))
            .filter((entry): entry is PDFStream => entry instanceof PDFStream)
        : [];
  return streams.map(decodedStream).filter((bytes): bytes is Uint8Array => bytes !== null);
}
