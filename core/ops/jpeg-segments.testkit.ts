/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * The metadata segments real cameras, phones and editors write into a JPEG,
 * built byte for byte so the tests can plant a fictional marker in each one,
 * plus the colour segments a decoder actually reads (JFIF, ICC, Adobe).
 */

import { segment } from './jpeg-encode.testkit';

const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP13 = 0xed;
const APP14 = 0xee;

const ascii = (text: string): number[] => [...Buffer.from(text, 'latin1')];
const u16 = (value: number): number[] => [value >> 8, value & 0xff];
const u32 = (value: number): number[] => [...u16(value >>> 16), ...u16(value & 0xffff)];

/** JFIF 1.01, 72 dpi; `thumbnail` adds an uncompressed RGB thumbnail of that many pixels square. */
export function jfif(thumbnail = 0): Uint8Array {
  const pixels = new Array<number>(3 * thumbnail * thumbnail).fill(0x5a);
  return segment(APP0, [
    ...ascii('JFIF\0'),
    1,
    1,
    1,
    ...u16(72),
    ...u16(72),
    thumbnail,
    thumbnail,
    ...pixels,
  ]);
}

/** A JFIF extension segment holding a thumbnail – a second, smaller copy of the picture. */
export function jfxxThumbnail(marker: string): Uint8Array {
  return segment(APP0, [
    ...ascii('JFXX\0'),
    0x13,
    2,
    2,
    ...new Array<number>(12).fill(0x7f),
    ...ascii(marker),
  ]);
}

/**
 * Camera EXIF: big-endian TIFF with Orientation (rotate 90 degrees, value 6)
 * and Artist holding the marker – what a phone writes on a sideways photo.
 */
export function exif(marker: string, orientation = 6): Uint8Array {
  const artist = [...ascii(marker), 0];
  const entries = 2;
  const artistOffset = 8 + 2 + entries * 12 + 4;
  const ifd = [
    ...u16(entries),
    ...[...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0],
    ...[...u16(0x013b), ...u16(2), ...u32(artist.length), ...u32(artistOffset)],
    ...u32(0),
  ];
  return segment(APP1, [...ascii('Exif\0\0'), ...ascii('MM\0*'), ...u32(8), ...ifd, ...artist]);
}

/** An XMP packet in APP1, the editing-history carrier Photoshop and Lightroom write. */
export function xmp(marker: string): Uint8Array {
  const packet =
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    `<dc:creator>${marker}</dc:creator></x:xmpmeta><?xpacket end="w"?>`;
  return segment(APP1, [...ascii('http://ns.adobe.com/xap/1.0/\0'), ...ascii(packet)]);
}

/** A free-text JPEG comment (COM). */
export function comment(marker: string): Uint8Array {
  return segment(0xfe, ascii(marker));
}

/** Photoshop's APP13 image resource block carrying an IPTC By-line (2:80). */
export function photoshopIptc(marker: string): Uint8Array {
  const iptc = [0x1c, 2, 80, ...u16(marker.length), ...ascii(marker)];
  const padded = iptc.length % 2 === 0 ? iptc : [...iptc, 0];
  const resource = [...ascii('8BIM'), ...u16(0x0404), 0, 0, ...u32(iptc.length), ...padded];
  return segment(APP13, [...ascii('Photoshop 3.0\0'), ...resource]);
}

/** A Multi-Picture Format index in APP2: phones point it at a second picture after EOI. */
export function multiPicture(marker: string): Uint8Array {
  return segment(APP2, [...ascii('MPF\0'), ...ascii('MM\0*'), ...u32(8), ...ascii(marker)]);
}

/** Any other APPn payload (APP3 to APP12, APP15): vendor data no decoder reads. */
export function vendorApp(marker: number, text: string): Uint8Array {
  return segment(marker, ascii(text));
}

/** An ICC profile split across `parts` APP2 segments, the way large profiles must be. */
export function iccProfile(profile: Uint8Array, parts: number): Uint8Array[] {
  const size = Math.ceil(profile.length / parts);
  return Array.from({ length: parts }, (_, index) =>
    segment(APP2, [
      ...ascii('ICC_PROFILE\0'),
      index + 1,
      parts,
      ...profile.subarray(index * size, (index + 1) * size),
    ])
  );
}

/** A stand-in profile for decoders that do not apply ICC: a valid header, no tags. */
export function placeholderProfile(): Uint8Array {
  const header = new Uint8Array(132);
  header.set(u32(132), 0);
  header.set(ascii('mntrRGB XYZ '), 12);
  header.set(ascii('acsp'), 36);
  return header;
}

/** Adobe's APP14: transform 0 = stored as is (RGB or CMYK), 1 = YCbCr, 2 = YCCK. */
export function adobe(transform: number): Uint8Array {
  return segment(APP14, [...ascii('Adobe'), ...u16(100), ...u16(0), ...u16(0), transform]);
}

export interface ListedSegment {
  marker: number;
  /** The payload's opening bytes as text, e.g. "Exif", "ICC_PROFILE", "Adobe". */
  label: string;
}

/**
 * Every marker in the file in order, read independently of the code under
 * test: entropy-coded data is skipped by its 0xFF00 stuffing rule.
 */
export function listSegments(jpeg: Uint8Array): ListedSegment[] {
  const listed: ListedSegment[] = [];
  let cursor = 2;
  while (cursor + 1 < jpeg.length) {
    const marker = jpeg[cursor + 1] ?? 0;
    if (marker === 0xd9) return [...listed, { marker, label: '' }];
    const length = ((jpeg[cursor + 2] ?? 0) << 8) | (jpeg[cursor + 3] ?? 0);
    const label = Buffer.from(jpeg.subarray(cursor + 4, cursor + 4 + Math.min(length - 2, 16)))
      .toString('latin1')
      .replace(/[^ -~].*$/s, '');
    listed.push({ marker, label });
    cursor += 2 + length;
    if (marker === 0xda) cursor = nextMarker(jpeg, cursor);
  }
  return listed;
}

function nextMarker(jpeg: Uint8Array, from: number): number {
  let cursor = from;
  while (cursor + 1 < jpeg.length) {
    const next = jpeg[cursor + 1] ?? 0;
    if (jpeg[cursor] === 0xff && next !== 0 && (next < 0xd0 || next > 0xd7)) return cursor;
    cursor += 1;
  }
  return jpeg.length;
}
