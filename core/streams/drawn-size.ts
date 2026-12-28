/**
 * Whether one stream of a page would unpack past the ceiling when pdf.js draws
 * from it. pdf.js has no ceiling of its own (its `maxImageSize` only skips a
 * picture without saying so), so the viewer asks this first.
 *
 * Cheap on an ordinary file, because nothing is unpacked unless it could pass
 * the ceiling: Flate turns one packed byte into at most 1,032, so a stream
 * whose worst case stays under the ceiling is answered from its length alone.
 * A picture is measured by the size its dictionary gives it, which is what
 * pdf.js reads of it – or, for a JPEG, JPEG 2000 or JBIG2 picture, by the size
 * its own header claims when that is larger (codec-size.ts), since the decoder
 * goes by the header. Anything else that could pass goes through decodeCapped,
 * the same capped decoder every other reader in the app uses.
 */

import { PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';
import { headerBytes, isSizedCodec } from './codec-size';
import { decodeCapped, StreamTooLargeError } from './decode-capped';

/** The most one packed byte can become through each filter, by every name pdf.js accepts. */
const GROWTH: Readonly<Record<string, number>> = {
  FlateDecode: 1032,
  Fl: 1032,
  LZWDecode: 3500,
  LZW: 3500,
  RunLengthDecode: 64,
  RL: 64,
  ASCII85Decode: 4,
  A85: 4,
  ASCIIHexDecode: 1,
  AHx: 1,
};

/** pdf.js accepts the short names; pdf-lib (and so decodeCapped) only the long ones. */
const SPELLED_OUT: Readonly<Record<string, string>> = {
  Fl: 'FlateDecode',
  LZW: 'LZWDecode',
  RL: 'RunLengthDecode',
  A85: 'ASCII85Decode',
  AHx: 'ASCIIHexDecode',
};

/** Colour components per pixel by colour space family; anything unnamed counts as four. */
const COMPONENTS: Readonly<Record<string, number>> = {
  DeviceGray: 1,
  G: 1,
  CalGray: 1,
  Indexed: 1,
  I: 1,
  Separation: 1,
  DeviceRGB: 3,
  RGB: 3,
  CalRGB: 3,
  Lab: 3,
  DeviceCMYK: 4,
  CMYK: 4,
};
const WIDEST = 4;

/** Streams pdf.js never draws a page from. */
const NOT_DRAWN = new Set(['EmbeddedFile', 'Metadata', 'ObjStm', 'XRef']);

function nameOf(object: PDFObject | undefined): string | undefined {
  return object instanceof PDFName ? object.decodeText() : undefined;
}

function numberAt(dict: PDFDict, key: string): number | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

function filterNames(dict: PDFDict): string[] {
  const filter = dict.lookup(PDFName.of('Filter'));
  if (filter instanceof PDFArray) {
    return filter.asArray().map((entry) => nameOf(dict.context.lookup(entry)) ?? '');
  }
  const single = nameOf(filter);
  return single === undefined ? [] : [single];
}

/** A colour space given as an array: [/ICCBased stream], [/DeviceN names …], [/Indexed …]. */
function arrayComponents(space: PDFArray): number {
  const family = nameOf(space.lookup(0)) ?? '';
  const detail = space.size() > 1 ? space.lookup(1) : undefined;
  if (family === 'ICCBased' && detail instanceof PDFRawStream) {
    return numberAt(detail.dict, 'N') ?? WIDEST;
  }
  if (family === 'DeviceN' && detail instanceof PDFArray) return detail.size();
  return componentsNamed(family);
}

/** Components per pixel of a colour space family by name, short or full; unknown counts as four. */
export function componentsNamed(family: string): number {
  return COMPONENTS[family] ?? WIDEST;
}

function componentsOf(space: PDFObject | undefined): number {
  if (space instanceof PDFArray) return arrayComponents(space);
  return componentsNamed(nameOf(space) ?? '');
}

/** What a picture unpacks to: its pixels at its own depth, as its dictionary gives them. */
export function imageBytes(dict: PDFDict): number {
  const width = numberAt(dict, 'Width') ?? 0;
  const height = numberAt(dict, 'Height') ?? 0;
  const mask = dict.lookup(PDFName.of('ImageMask')) === PDFBool.True;
  const bits = mask ? 1 : (numberAt(dict, 'BitsPerComponent') ?? 8);
  const components = mask ? 1 : componentsOf(dict.lookup(PDFName.of('ColorSpace')));
  return Math.ceil((width * components * bits) / 8) * height;
}

/** The most the packed bytes could unpack to; Infinity when a filter has no known bound. */
function worstCase(packedBytes: number, filters: readonly string[]): number {
  return filters.reduce((size, filter) => size * (GROWTH[filter] ?? Infinity), packedBytes);
}

/**
 * The same data under `filters` – the stream's own, or the first few of them –
 * each by the name pdf-lib knows it by, with its own /DecodeParms entry.
 */
function underFilters(stream: PDFRawStream, filters: readonly string[]): PDFRawStream {
  if (filters.length === 0) return stream;
  const dict = stream.dict.clone();
  const names = filters.map((filter) => PDFName.of(SPELLED_OUT[filter] ?? filter));
  const [only] = names;
  dict.set(
    PDFName.of('Filter'),
    names.length === 1 && only !== undefined ? only : dict.context.obj(names)
  );
  const params = dict.lookup(PDFName.of('DecodeParms'));
  if (params instanceof PDFArray) {
    dict.set(PDFName.of('DecodeParms'), dict.context.obj(params.asArray().slice(0, names.length)));
  }
  return PDFRawStream.of(dict, stream.contents);
}

const TOO_LARGE = 'too large';

/** The stream unpacked under the ceiling; TOO_LARGE past it; null when pdf-lib cannot undo it. */
function unpacked(stream: PDFRawStream, limit: number): Uint8Array | typeof TOO_LARGE | null {
  try {
    return decodeCapped(stream, limit);
  } catch (error) {
    // Only the ceiling counts here: a stream pdf-lib cannot undo is pdf.js's to
    // make what it can of, as it always was.
    return error instanceof StreamTooLargeError ? TOO_LARGE : null;
  }
}

/** A JBIG2 picture's shared segments (/JBIG2Globals), which its header reading needs too. */
function jbig2Globals(stream: PDFRawStream, index: number, limit: number): Uint8Array | undefined {
  const params = stream.dict.lookup(PDFName.of('DecodeParms'));
  const own = params instanceof PDFArray ? params.lookup(index) : params;
  const globals = own instanceof PDFDict ? own.lookup(PDFName.of('JBIG2Globals')) : undefined;
  const data = globals instanceof PDFRawStream ? unpacked(globals, limit) : null;
  return data instanceof Uint8Array ? data : undefined;
}

/**
 * True when a JPEG, JPEG 2000 or JBIG2 picture's own header claims more than
 * `limit`. The filters before the codec are undone first, under the ceiling:
 * what they unpack to is held in memory too.
 */
function codecPastLimit(stream: PDFRawStream, filters: readonly string[], limit: number): boolean {
  const last = filters.length - 1;
  const codec = filters[last];
  if (codec === undefined || !isSizedCodec(codec)) return false;
  const data =
    last === 0 ? stream.contents : unpacked(underFilters(stream, filters.slice(0, last)), limit);
  if (data === TOO_LARGE) return true;
  if (data === null) return false;
  const globals = codec === 'JBIG2Decode' ? jbig2Globals(stream, last, limit) : undefined;
  return (headerBytes(codec, data, globals) ?? 0) > limit;
}

/** True when drawing from `stream` would unpack more than `limit` bytes. */
export function unpacksPastLimit(stream: PDFRawStream, limit: number): boolean {
  const { dict } = stream;
  if (NOT_DRAWN.has(nameOf(dict.lookup(PDFName.of('Type'))) ?? '')) return false;
  const filters = filterNames(dict);
  if (nameOf(dict.lookup(PDFName.of('Subtype'))) === 'Image') {
    return imageBytes(dict) > limit || codecPastLimit(stream, filters, limit);
  }
  if (worstCase(stream.contents.length, filters) <= limit) return false;
  return unpacked(underFilters(stream, filters), limit) === TOO_LARGE;
}

/**
 * A stream of drawing instructions unpacked under the ceiling, for reading the
 * pictures written into it; null when it cannot be (one that unpacks past the
 * ceiling is named by `unpacksPastLimit` already).
 */
export function drawingInstructions(stream: PDFRawStream, limit: number): Uint8Array | null {
  const data = unpacked(underFilters(stream, filterNames(stream.dict)), limit);
  return data instanceof Uint8Array ? data : null;
}
