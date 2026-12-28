/**
 * TEST SUPPORT ONLY. Picture headers built by hand, a few dozen bytes each, that
 * claim whatever size a test asks for – so a test can show a header that lies
 * about its size without ever building a large picture.
 */

function u16(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff];
}

function u32(value: number): number[] {
  return [...u16(Math.floor(value / 0x10000)), ...u16(value % 0x10000)];
}

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

export interface JpegShape {
  width: number;
  height: number;
  components?: number;
  /** The start-of-frame marker: C0 baseline, C2 progressive. */
  frame?: number;
  /** A height left to a DNL segment after the scan (the frame says 0). */
  dnlHeight?: number;
}

/** SOI, a JFIF APP0, a quantisation table, the frame header, a scan header and EOI. */
export function jpeg(shape: JpegShape): Uint8Array {
  const components = shape.components ?? 3;
  const app0 = [0xff, 0xe0, ...u16(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const dqt = [0xff, 0xdb, ...u16(67), 0, ...new Array<number>(64).fill(1)];
  const ids = Array.from({ length: components }, (_unused, id) => [id + 1, 0x11, 0]).flat();
  const frameHeight = shape.dnlHeight === undefined ? shape.height : 0;
  const sof = [0xff, shape.frame ?? 0xc0, ...u16(8 + components * 3), 8];
  const frame = [...sof, ...u16(frameHeight), ...u16(shape.width), components, ...ids];
  const sos = [0xff, 0xda, ...u16(8), 1, 1, 0, 0, 63, 0, 0x12, 0x34];
  const dnl = shape.dnlHeight === undefined ? [] : [0xff, 0xdc, ...u16(4), ...u16(shape.dnlHeight)];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...dqt, ...frame, ...sos, ...dnl, 0xff, 0xd9]);
}

export interface JpxShape {
  width: number;
  height: number;
  components?: number;
  /** Offsets subtracted from the size, as SIZ defines it. */
  offsetX?: number;
  offsetY?: number;
}

/** A bare codestream: SOC, then the SIZ marker segment. */
export function codestream(shape: JpxShape): Uint8Array {
  const components = shape.components ?? 3;
  const offsetX = shape.offsetX ?? 0;
  const offsetY = shape.offsetY ?? 0;
  const siz = [
    0xff,
    0x51,
    ...u16(38 + components * 3),
    ...u16(0),
    ...u32(shape.width + offsetX),
    ...u32(shape.height + offsetY),
    ...u32(offsetX),
    ...u32(offsetY),
    ...u32(256),
    ...u32(256),
    ...u32(0),
    ...u32(0),
    ...u16(components),
    ...Array.from({ length: components }, () => [7, 1, 1]).flat(),
  ];
  return Uint8Array.from([0xff, 0x4f, ...siz]);
}

function box(type: string, body: readonly number[]): number[] {
  return [...u32(8 + body.length), ...ascii(type), ...body];
}

/** A JP2 file: signature, file type, a header box holding `header`'s ihdr, and `stream` as its codestream. */
export function jp2(header: JpxShape, stream: JpxShape): Uint8Array {
  const components = header.components ?? 3;
  const ihdr = box('ihdr', [
    ...u32(header.height),
    ...u32(header.width),
    ...u16(components),
    7,
    7,
    0,
    0,
  ]);
  return Uint8Array.from([
    ...box('jP  ', [0x0d, 0x0a, 0x87, 0x0a]),
    ...box('ftyp', [...ascii('jp2 '), 0, 0, 0, 0, ...ascii('jp2 ')]),
    ...box('jp2h', ihdr),
    ...box('jp2c', [...codestream(stream)]),
  ]);
}

export interface Jbig2Segment {
  type: number;
  data: number[];
  /** Leave the data length unknown (all ones), as an immediate region may. */
  unknownLength?: boolean;
}

/** Segments in the embedded (sequential) form a PDF stream holds them. */
export function jbig2(segments: readonly Jbig2Segment[], fileHeader = false): Uint8Array {
  const head = fileHeader ? [0x97, 0x4a, 0x42, 0x32, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, ...u32(1)] : [];
  const body = segments.flatMap((segment, number) => [
    ...u32(number),
    segment.type,
    0x00,
    0x01,
    ...(segment.unknownLength === true ? u32(0xffffffff) : u32(segment.data.length)),
    ...segment.data,
  ]);
  return Uint8Array.from([...head, ...body]);
}

/** A page information segment's data: width, height, resolution, flags, striping. */
export function pageInformation(width: number, height: number): Jbig2Segment {
  return { type: 48, data: [...u32(width), ...u32(height), ...u32(0), ...u32(0), 0, ...u16(0)] };
}

/** An immediate generic region: its region information and a byte of coded data. */
export function genericRegion(width: number, height: number, y = 0): Jbig2Segment {
  return { type: 38, data: [...u32(width), ...u32(height), ...u32(0), ...u32(y), 0, 0, 0] };
}

/** An end-of-stripe segment: the last row of the stripe. */
export function endOfStripe(row: number): Jbig2Segment {
  return { type: 50, data: u32(row) };
}
