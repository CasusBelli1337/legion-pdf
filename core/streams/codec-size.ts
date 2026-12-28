/**
 * How big a compressed picture says it is, from its own header. A JPEG, JPEG
 * 2000 or JBIG2 picture carries its size inside the data, and the decoder
 * allocates by THAT size, not by the /Width and /Height the PDF declares; a
 * 10 x 10 picture whose header claims 60,000 x 60,000 would unpack to gigabytes.
 * Only the header is read here – nothing is decoded and nothing is allocated.
 *
 * Every answer is in the same unit as drawn-size.ts's `imageBytes`: the pixels
 * at their own depth, so the larger of the two is what the ceiling is held to.
 * Null means the header could not be read; the declared size then stands, and
 * the decoder will refuse the picture as it always did.
 */

/** Pixels at a depth, in bytes, the way drawn-size.ts measures a picture. */
function pixelBytes(width: number, height: number, components: number, bits: number): number {
  return Math.ceil((width * components * bits) / 8) * height;
}

function u16(data: Uint8Array, at: number): number {
  return ((data[at] ?? 0) << 8) | (data[at + 1] ?? 0);
}

function u32(data: Uint8Array, at: number): number {
  return u16(data, at) * 0x10000 + u16(data, at + 2);
}

/* ── JPEG ─────────────────────────────────────────────────────────────── */

/** Start-of-frame markers: C0–CF but the Huffman (C4), arithmetic (CC) and reserved (C8) ones. */
function isFrameMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** A frame that leaves its height to a later DNL segment (FF DC, length 4) gets it from there. */
function heightFromDnl(data: Uint8Array, from: number): number {
  for (let at = from; at + 5 < data.length; at += 1) {
    if (data[at] === 0xff && data[at + 1] === 0xdc && u16(data, at + 2) === 4) {
      return u16(data, at + 4);
    }
  }
  return 0;
}

/** Markers that stand alone, with no length after them: restarts, TEM, SOI. */
function standsAlone(marker: number): boolean {
  return (marker >= 0xd0 && marker <= 0xd8) || marker === 0x01;
}

/** The next marker at or after `at`, stepping over fill bytes and strays as decoders do. */
function markerAt(data: Uint8Array, from: number): { marker: number; at: number } | null {
  for (let at = from; at + 1 < data.length; at += 1) {
    const marker = data[at + 1] ?? 0;
    if (data[at] === 0xff && marker !== 0xff && marker !== 0x00) return { marker, at };
  }
  return null;
}

/** A frame header (SOFn): precision, height, width, components. */
function frameBytes(data: Uint8Array, at: number): number | null {
  if (at + 9 >= data.length) return null;
  const sofHeight = u16(data, at + 5);
  const height = sofHeight === 0 ? heightFromDnl(data, at + 4) : sofHeight;
  return pixelBytes(u16(data, at + 7), height, data[at + 9] ?? 0, Math.max(8, data[at + 4] ?? 8));
}

/** Walks the marker segments from SOI to the first frame header. */
export function jpegBytes(data: Uint8Array): number | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) return null;
  for (let found = markerAt(data, 2); found !== null;) {
    const { marker, at } = found;
    if (marker === 0xd9 || marker === 0xda) return null; // the end or the image data, no frame
    if (isFrameMarker(marker)) return frameBytes(data, at);
    found = markerAt(data, standsAlone(marker) ? at + 2 : at + 2 + u16(data, at + 2));
  }
  return null;
}

/* ── JPEG 2000 ────────────────────────────────────────────────────────── */

const JP2_SIGNATURE = [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20];

function startsWith(data: Uint8Array, prefix: readonly number[], at = 0): boolean {
  return prefix.every((byte, index) => data[at + index] === byte);
}

function boxType(data: Uint8Array, at: number): string {
  return String.fromCharCode(...data.subarray(at + 4, at + 8));
}

/** The image header box (ihdr) inside the JP2 header box: height, width, components, depth. */
function ihdrBytes(data: Uint8Array): number | null {
  for (let at = 0; at + 8 <= data.length;) {
    const length = u32(data, at);
    const type = boxType(data, at);
    if (type === 'jp2h') {
      at += 8; // a superbox: its first child follows its own header
      continue;
    }
    if (type === 'ihdr') {
      const depth = data[at + 18] ?? 0;
      const bits = depth === 0xff ? 8 : (depth & 0x7f) + 1;
      return pixelBytes(
        u32(data, at + 12),
        u32(data, at + 8),
        u16(data, at + 16),
        Math.max(8, bits)
      );
    }
    if (length < 8) return null; // 0 (to the end) or an extended length: no header box before it
    at += length;
  }
  return null;
}

/**
 * The codestream's size marker (SIZ, FF 51), found as pdf.js finds it: the
 * first FF 51 anywhere in the data. Width and height are the image area less
 * its offsets; the depth is the deepest component's.
 */
function sizBytes(data: Uint8Array): number | null {
  for (let at = 0; at + 40 < data.length; at += 1) {
    if (data[at] !== 0xff || data[at + 1] !== 0x51) continue;
    const width = u32(data, at + 6) - u32(data, at + 14);
    const height = u32(data, at + 10) - u32(data, at + 18);
    const components = u16(data, at + 38);
    let bits = 8;
    for (let index = 0; index < components; index += 1) {
      const depth = data[at + 40 + index * 3];
      if (depth === undefined) break;
      bits = Math.max(bits, (depth & 0x7f) + 1);
    }
    return pixelBytes(Math.max(0, width), Math.max(0, height), components, bits);
  }
  return null;
}

export function jpxBytes(data: Uint8Array): number | null {
  const fromSiz = sizBytes(data);
  const fromIhdr = startsWith(data, JP2_SIGNATURE) ? ihdrBytes(data) : null;
  if (fromSiz === null) return fromIhdr;
  return Math.max(fromSiz, fromIhdr ?? 0);
}

/* ── JBIG2 ────────────────────────────────────────────────────────────── */

const JBIG2_FILE = [0x97, 0x4a, 0x42, 0x32, 0x0d, 0x0a, 0x1a, 0x0a];
const PAGE_INFORMATION = 48;
const END_OF_STRIPE = 50;
/** Text, halftone, generic and refinement regions: their data opens with the region's size. */
const REGIONS = new Set([4, 6, 7, 20, 22, 23, 36, 38, 39, 40, 42, 43]);
const UNKNOWN = 0xffffffff;

/** pdf.js takes the file header off before decoding; so does this. */
function withoutFileHeader(data: Uint8Array): Uint8Array {
  if (data.length < 9 || !startsWith(data, JBIG2_FILE)) return data;
  return data.subarray(((data[8] ?? 0) & 2) === 0 ? 13 : 9);
}

interface Segment {
  type: number;
  /** Where the segment's data starts, and how long it is (UNKNOWN when not said). */
  data: number;
  length: number;
}

/** One segment header (JBIG2 7.2), or null when it runs past the data. */
function segmentAt(data: Uint8Array, at: number): Segment | null {
  if (at + 11 > data.length) return null;
  const number = u32(data, at);
  const flags = data[at + 4] ?? 0;
  let referred = (data[at + 5] ?? 0) >> 5;
  let next = at + 6;
  if (referred === 7) {
    referred = u32(data, at + 5) & 0x1fffffff;
    next = at + 9 + Math.ceil((referred + 1) / 8);
  }
  next += referred * (number <= 256 ? 1 : number <= 65536 ? 2 : 4);
  next += (flags & 0x40) === 0 ? 1 : 4;
  if (next + 4 > data.length) return null;
  return { type: flags & 0x3f, data: next + 4, length: u32(data, next) };
}

interface Jbig2Tally {
  segments: number;
  pageWidth: number;
  rows: number;
  largestRegion: number;
}

/** What one segment adds: the page's width and height, a region's size, a stripe's last row. */
function tallySegment(chunk: Uint8Array, { type, data }: Segment, tally: Jbig2Tally): void {
  const width = u32(chunk, data);
  // An unknown height (all ones) is settled later in the data; it claims nothing here.
  const height = u32(chunk, data + 4) === UNKNOWN ? 0 : u32(chunk, data + 4);
  tally.segments += 1;
  if (type === PAGE_INFORMATION && data + 8 <= chunk.length) {
    tally.pageWidth = Math.max(tally.pageWidth, width);
    tally.rows = Math.max(tally.rows, height);
  } else if (REGIONS.has(type) && data + 16 <= chunk.length) {
    tally.largestRegion = Math.max(tally.largestRegion, pixelBytes(width, height, 1, 1));
    tally.rows = Math.max(tally.rows, u32(chunk, data + 12) + height);
  } else if (type === END_OF_STRIPE && data + 4 <= chunk.length) {
    tally.rows = Math.max(tally.rows, width + 1); // the stripe's last row, counted from 0
  }
}

/**
 * The page and its largest region at one bit per pixel – what the decoder keeps
 * of them. A page whose height is left open (striped) is as tall as the rows
 * its regions and stripes reach.
 */
export function jbig2Bytes(...chunks: Uint8Array[]): number | null {
  const tally: Jbig2Tally = { segments: 0, pageWidth: 0, rows: 0, largestRegion: 0 };
  for (const chunk of chunks.map(withoutFileHeader)) {
    for (let segment = segmentAt(chunk, 0); segment !== null;) {
      tallySegment(chunk, segment, tally);
      if (segment.length === UNKNOWN) break; // the end can only be found by decoding
      segment = segmentAt(chunk, segment.data + segment.length);
    }
  }
  if (tally.segments === 0) return null;
  return Math.max(tally.largestRegion, pixelBytes(tally.pageWidth, tally.rows, 1, 1));
}

/* ── by filter ────────────────────────────────────────────────────────── */

/** The codec filters whose data carries its own size, by every name pdf.js accepts. */
const CODECS: Readonly<Record<string, (data: Uint8Array, globals?: Uint8Array) => number | null>> =
  {
    DCTDecode: jpegBytes,
    DCT: jpegBytes,
    JPXDecode: jpxBytes,
    JBIG2Decode: (data, globals) =>
      globals === undefined ? jbig2Bytes(data) : jbig2Bytes(globals, data),
  };

/** True when `filter` is a codec whose header says how big the picture is. */
export function isSizedCodec(filter: string): boolean {
  return CODECS[filter] !== undefined;
}

/** What the picture's own header says it unpacks to; null for another filter or an unreadable header. */
export function headerBytes(filter: string, data: Uint8Array, globals?: Uint8Array): number | null {
  return CODECS[filter]?.(data, globals) ?? null;
}
