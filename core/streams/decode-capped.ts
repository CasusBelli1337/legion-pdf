/**
 * Undoing a PDF stream's filters with a ceiling on what comes out. Every place
 * the engine unpacks a stream from a file goes through here, so a few hundred
 * kilobytes built to unpack into gigabytes is refused at MAX_UNPACKED_STREAM_BYTES
 * instead of taking the computer's memory with it.
 *
 * The bytes are exactly the ones pdf-lib's own decoder gives (its errors too):
 * this only adds the ceiling, and does Flate natively because pdf-lib's
 * JavaScript inflater needed 47 seconds for 600 MB. Like pdf-lib, a /Predictor
 * in /DecodeParms is not undone; the callers that care already check for it.
 */

import { inflateRawSync, inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { MAX_UNPACKED_STREAM_BYTES, streamTooLargeMessage } from '@shared/size-limits';

/** A refusal, never "unreadable": the stream may be fine, it is only too big to unpack. */
export class StreamTooLargeError extends Error {
  readonly code = 'STREAM_TOO_LARGE';
  constructor(readonly limitBytes: number) {
    super(streamTooLargeMessage(limitBytes));
    this.name = 'StreamTooLargeError';
  }
}

/**
 * For a catch that turns a broken stream into "unreadable": a stream that was
 * only too big must still stop the operation, so it is thrown on.
 */
export function throwIfTooLarge(error: unknown): void {
  if (error instanceof StreamTooLargeError) throw error;
}

const FLATE = PDFName.of('FlateDecode');
/** How much of a non-Flate stream is unpacked between two looks at the running total. */
const CHUNK = 1024 * 1024;

type Decoder = ReturnType<typeof decodePDFRawStream>;

interface Stage {
  filter: PDFName;
  params: PDFDict | undefined;
}

/** The filters in the order they are undone, each with its own /DecodeParms entry. */
function stagesOf({ dict }: PDFRawStream): Stage[] {
  const filter = dict.lookup(PDFName.of('Filter'));
  const params = dict.lookup(PDFName.of('DecodeParms'));
  if (filter instanceof PDFName) {
    return [{ filter, params: params instanceof PDFDict ? params : undefined }];
  }
  if (!(filter instanceof PDFArray)) return [];
  return filter.asArray().map((_entry, index) => ({
    filter: filter.lookup(index, PDFName),
    params: params instanceof PDFArray ? params.lookupMaybe(index, PDFDict) : undefined,
  }));
}

/** One filter over `bytes`, as pdf-lib would build it, ready to be read a chunk at a time. */
function singleStage(owner: PDFRawStream, bytes: Uint8Array, stage: Stage): Decoder {
  const dict = owner.dict.context.obj({});
  dict.set(PDFName.of('Filter'), stage.filter);
  if (stage.params !== undefined) dict.set(PDFName.of('DecodeParms'), stage.params);
  return decodePDFRawStream(PDFRawStream.of(dict, bytes));
}

/** Reads a decoder to its end, refusing as soon as the running total passes `limit`. */
function drained(decoder: Decoder, limit: number): Uint8Array {
  let total = 0;
  for (;;) {
    const read = decoder.getBytes(CHUNK).length;
    total += read;
    if (total > limit) throw new StreamTooLargeError(limit);
    // A short read means the end was reached, so decode() returns what is buffered.
    if (read < CHUNK) return decoder.decode();
  }
}

function overLimit(error: unknown): boolean {
  return (
    error instanceof RangeError && (error as { code?: unknown }).code === 'ERR_BUFFER_TOO_LARGE'
  );
}

/**
 * Raw inflate past the two-byte header reads past a wrong or missing checksum
 * and stops at the last block, as pdf-lib's inflater does. Whatever zlib calls
 * broken (a stream cut short) goes through pdf-lib, so it fails or succeeds
 * exactly as it always did.
 */
function inflated(owner: PDFRawStream, bytes: Uint8Array, limit: number): Uint8Array {
  try {
    const out = inflateRawSync(bytes.subarray(2), { maxOutputLength: limit });
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch (error) {
    if (overLimit(error)) throw new StreamTooLargeError(limit);
    return drained(singleStage(owner, bytes, { filter: FLATE, params: undefined }), limit);
  }
}

/**
 * The stream's bytes with every filter undone. Throws pdf-lib's own error for a
 * filter it cannot undo, and StreamTooLargeError when any stage unpacks past
 * `limit`. An unfiltered stream is returned as stored: it unpacks to nothing
 * bigger than the file already is.
 */
export function decodeCapped(
  stream: PDFRawStream,
  limit: number = MAX_UNPACKED_STREAM_BYTES
): Uint8Array {
  // Building pdf-lib's decoder unpacks nothing yet, but refuses an unknown filter
  // or a bad Flate header with the very error callers have always seen.
  decodePDFRawStream(stream);
  return stagesOf(stream).reduce<Uint8Array>(
    (bytes, stage) =>
      stage.filter === FLATE
        ? inflated(stream, bytes, limit)
        : drained(singleStage(stream, bytes, stage), limit),
    stream.contents
  );
}

/**
 * zlib data found by scanning a file's raw bytes rather than through a stream
 * object, under the same ceiling. zlib's own errors pass through unchanged.
 */
export function inflateCapped(
  bytes: Uint8Array,
  limit: number = MAX_UNPACKED_STREAM_BYTES
): Buffer {
  try {
    return inflateSync(bytes, { maxOutputLength: limit });
  } catch (error) {
    if (overLimit(error)) throw new StreamTooLargeError(limit);
    throw error;
  }
}
