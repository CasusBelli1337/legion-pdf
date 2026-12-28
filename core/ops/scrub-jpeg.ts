/**
 * A JPEG embedded in a PDF is stored whole, camera data and all: EXIF (the
 * device, the date it was taken, sometimes where, and a thumbnail), XMP (the
 * editing history), Photoshop/IPTC captions, free-text comments, and whatever a
 * phone appends after the picture ends (a second picture, a depth map, a short
 * video). None of it is drawn; all of it can be read. This keeps only the bytes
 * a decoder reads to draw the picture: scrub-jpeg.test.ts proves pdf.js decodes
 * the same pixels before and after, and in December 2026 poppler, Ghostscript
 * and pdf.js inside Chromium rendered every one of its cases identically too.
 *
 * One accepted difference: pdf.js will not hand a JPEG with TWO EXIF blocks to
 * Chromium's decoder and draws it with its own. Once the blocks are gone,
 * Chromium draws it like every other JPEG – within one colour level, but with
 * its ICC profile applied, which pdf.js's own decoder ignores. Keeping the
 * blocks to avoid that would keep the metadata.
 */

import { PDFArray, PDFName, PDFRawStream } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const COMMENT = 0xfe;
const APP0 = 0xe0;
const APP15 = 0xef;
/** Not a marker: the entropy-coded picture data that follows a scan header. */
const SCAN_DATA = -1;

/**
 * The APP segments decoders read, by the identifier that opens them. JFIF tells
 * libjpeg (poppler, Ghostscript) a 3-component picture is YCbCr. Adobe's flag
 * says whether CMYK, YCCK or RGB data was colour-transformed: without it a YCCK
 * picture decodes in the wrong colours everywhere. Chromium, which draws the
 * app's 3-component and gray pictures, applies the ICC profile: without it the
 * colours shift. The same markers also carry metadata – APP0 a JFXX thumbnail,
 * APP2 Multi-Picture or FlashPix data – and those go.
 */
const KEPT_APP: ReadonlyMap<number, string> = new Map([
  [APP0, 'JFIF\0'],
  [0xe2, 'ICC_PROFILE\0'],
  [0xee, 'Adobe'],
]);

interface Part {
  marker: number;
  start: number;
  end: number;
  /** Where the payload starts, after the marker and its two length bytes. */
  payload: number;
}

function hasNoLength(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

/** Where the marker byte pair starts once the 0xFF fill bytes a writer may pad with are passed. */
function pastFill(jpeg: Uint8Array, at: number): number {
  let cursor = at;
  while (jpeg[cursor + 1] === 0xff) cursor += 1;
  return cursor;
}

/** The marker part starting at `at`, or null when none is there or its length runs off the end. */
function markerPart(jpeg: Uint8Array, at: number): Part | null {
  if (jpeg[at] !== 0xff) return null;
  const cursor = pastFill(jpeg, at);
  const marker = jpeg[cursor + 1] ?? 0;
  if (marker === 0x00) return null;
  const payload = cursor + 4;
  if (marker === EOI || hasNoLength(marker)) return { marker, start: at, end: cursor + 2, payload };
  if (payload > jpeg.length) return null;
  const length = Buffer.from(jpeg.subarray(cursor + 2, payload)).readUInt16BE(0);
  const end = cursor + 2 + length;
  return length >= 2 && end <= jpeg.length ? { marker, start: at, end, payload } : null;
}

/** Where a scan's entropy-coded data stops: at the next real marker (0xFF00 and RSTn are data). */
function scanDataEnd(jpeg: Uint8Array, from: number): number {
  for (let at = from; at + 1 < jpeg.length; at += 1) {
    const next = jpeg[at + 1] ?? 0;
    const isData = next === 0x00 || next === 0xff || (next >= 0xd0 && next <= 0xd7);
    if (jpeg[at] === 0xff && !isData) return at;
  }
  return jpeg.length;
}

/**
 * Every part of the file from SOI to EOI in order – scans and the segments
 * between progressive scans included – or null when the file is not a JPEG
 * this can read whole, which is then left exactly as it is.
 */
function partsOf(jpeg: Uint8Array): Part[] | null {
  if (jpeg[0] !== 0xff || jpeg[1] !== SOI) return null;
  const parts: Part[] = [{ marker: SOI, start: 0, end: 2, payload: 2 }];
  let cursor = 2;
  while (cursor < jpeg.length) {
    const part = markerPart(jpeg, cursor);
    if (part === null) return null;
    parts.push(part);
    if (part.marker === EOI) return parts;
    cursor = part.end;
    if (part.marker === SOS) {
      cursor = scanDataEnd(jpeg, part.end);
      parts.push({ marker: SCAN_DATA, start: part.end, end: cursor, payload: part.end });
    }
  }
  return parts;
}

function opensWith(jpeg: Uint8Array, at: number, identifier: string): boolean {
  return Buffer.from(jpeg.subarray(at, at + identifier.length)).toString('latin1') === identifier;
}

function isMetadata(jpeg: Uint8Array, part: Part): boolean {
  if (part.marker === COMMENT) return true;
  if (part.marker < APP0 || part.marker > APP15) return false;
  const identifier = KEPT_APP.get(part.marker);
  return identifier === undefined || !opensWith(jpeg, part.payload, identifier);
}

const JFIF_FIXED_BYTES = 14;

/** JFIF without its optional thumbnail: decoders read only the 14 fixed bytes. */
function jfifWithoutThumbnail(jpeg: Uint8Array, part: Part): Uint8Array | null {
  const isJfif = part.marker === APP0 && part.end - part.payload > JFIF_FIXED_BYTES;
  if (!isJfif) return null;
  const fixed = Uint8Array.from(jpeg.subarray(part.payload, part.payload + JFIF_FIXED_BYTES));
  fixed[12] = 0;
  fixed[13] = 0;
  return Uint8Array.from([0xff, APP0, 0, JFIF_FIXED_BYTES + 2, ...fixed]);
}

function concat(pieces: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    joined.set(piece, offset);
    offset += piece.length;
  }
  return joined;
}

/** The JPEG without its metadata, or null when it has none (or is not a JPEG this can read). */
export function jpegWithoutMetadata(jpeg: Uint8Array): Uint8Array | null {
  const parts = partsOf(jpeg);
  if (parts === null) return null;
  let changed = (parts.at(-1)?.end ?? 0) < jpeg.length;
  const pieces: Uint8Array[] = [];
  for (const part of parts) {
    if (isMetadata(jpeg, part)) {
      changed = true;
      continue;
    }
    const trimmed = jfifWithoutThumbnail(jpeg, part);
    changed ||= trimmed !== null;
    pieces.push(trimmed ?? jpeg.subarray(part.start, part.end));
  }
  return changed ? concat(pieces) : null;
}

function isPlainDct(filter: PDFObject | undefined): boolean {
  if (filter instanceof PDFName) return filter.decodeText() === 'DCTDecode';
  return (
    filter instanceof PDFArray &&
    filter.size() === 1 &&
    filter.get(0) instanceof PDFName &&
    (filter.get(0) as PDFName).decodeText() === 'DCTDecode'
  );
}

/** Rewrites every JPEG picture that carried metadata; returns how many changed. */
export function stripJpegMetadata(document: PDFDocument): number {
  let changed = 0;
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    if (!isPlainDct(object.dict.lookup(PDFName.of('Filter')))) continue;
    const cleaned = jpegWithoutMetadata(object.contents);
    if (cleaned === null) continue;
    document.context.assign(ref, PDFRawStream.of(object.dict, cleaned));
    changed += 1;
  }
  return changed;
}
