/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * A deliberately small JPEG encoder, so the metadata tests build every picture
 * they need in-test (baseline or progressive; 1, 3 or 4 components) instead of
 * committing binary fixtures. Every component is stored at full resolution and
 * every Huffman code has one fixed length: valid JPEG, just not a small one.
 */

export interface RawPicture {
  /** A multiple of 8, so no block needs edge padding. */
  width: number;
  /** A multiple of 8. */
  height: number;
  /** One plane per component, row by row, already in the colour model the JPEG stores. */
  planes: Uint8Array[];
}

export interface EncodeOptions {
  progressive?: boolean;
  /** Whole segments (marker included) written straight after SOI. */
  header?: Uint8Array[];
  /** Whole segments written after the first scan (progressive pictures only). */
  betweenScans?: Uint8Array[];
  /** Bytes appended after EOI, the way phones append a second picture or a video. */
  trailer?: Uint8Array;
  /** MCUs between restart markers (RST0-RST7 inside the scan data), as cameras write them. */
  restartInterval?: number;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
const QUANT = 4;
const DC_SYMBOLS = Array.from({ length: 12 }, (_, size) => size);
const AC_SYMBOLS = [
  0x00,
  0xf0,
  ...Array.from({ length: 160 }, (_, i) => ((i % 16) << 4) | (Math.floor(i / 16) + 1)),
];
const AC_CODE = new Map(AC_SYMBOLS.map((symbol, code) => [symbol, code]));
const COS = Array.from({ length: 64 }, (_, i) =>
  Math.cos(((2 * (i % 8) + 1) * Math.floor(i / 8) * Math.PI) / 16)
);

/** A whole marker segment: FF, marker, two length bytes, payload. */
export function segment(marker: number, payload: Uint8Array | number[]): Uint8Array {
  const length = payload.length + 2;
  return Uint8Array.from([0xff, marker, length >> 8, length & 0xff, ...payload]);
}

class BitWriter {
  private readonly bytes: number[] = [];
  private accumulator = 0;
  private count = 0;

  write(value: number, length: number): void {
    for (let bit = length - 1; bit >= 0; bit -= 1) {
      this.accumulator = (this.accumulator << 1) | ((value >> bit) & 1);
      this.count += 1;
      if (this.count === 8) {
        this.bytes.push(this.accumulator);
        if (this.accumulator === 0xff) this.bytes.push(0x00);
        this.accumulator = 0;
        this.count = 0;
      }
    }
  }

  /** Pads the last byte with 1 bits, as the standard asks before a marker. */
  align(): void {
    if (this.count > 0) this.write((1 << (8 - this.count)) - 1, 8 - this.count);
  }

  restart(index: number): void {
    this.align();
    this.bytes.push(0xff, 0xd0 + (index % 8));
  }

  finish(): number[] {
    this.align();
    return this.bytes;
  }
}

function bitSize(value: number): number {
  return 32 - Math.clz32(Math.abs(value));
}

function writeValue(writer: BitWriter, value: number, size: number): void {
  if (size > 0) writer.write(value >= 0 ? value : value + (1 << size) - 1, size);
}

/** The 8-point DCT with JPEG's scaling (C(u)/2 times the sum). */
function dct8(values: number[]): number[] {
  return Array.from({ length: 8 }, (_, u) => {
    let sum = 0;
    for (let x = 0; x < 8; x += 1) sum += (values[x] ?? 0) * (COS[u * 8 + x] ?? 0);
    return (sum * (u === 0 ? Math.SQRT1_2 : 1)) / 2;
  });
}

/** The quantised DCT of one 8x8 block, in zigzag order. */
function blockCoefficients(picture: RawPicture, plane: number, bx: number, by: number): number[] {
  const samples = picture.planes[plane] ?? new Uint8Array(0);
  const sample = (x: number, y: number): number =>
    (samples[(by * 8 + y) * picture.width + bx * 8 + x] ?? 0) - 128;
  const rows = Array.from({ length: 8 }, (_, y) =>
    dct8(Array.from({ length: 8 }, (_, x) => sample(x, y)))
  );
  const columns = Array.from({ length: 8 }, (_, u) => dct8(rows.map((row) => row[u] ?? 0)));
  return ZIGZAG.map((index) =>
    Math.round((columns[index % 8]?.[Math.floor(index / 8)] ?? 0) / QUANT)
  );
}

/** One block's AC coefficients from `first` to `last`; EOB when the band ends in zeros. */
function writeAcBand(writer: BitWriter, zz: number[], first: number, last: number): void {
  let run = 0;
  for (let k = first; k <= last; k += 1) {
    const value = zz[k] ?? 0;
    if (value === 0) {
      run += 1;
      continue;
    }
    for (; run > 15; run -= 16) writer.write(AC_CODE.get(0xf0) ?? 0, 8);
    const size = bitSize(value);
    writer.write(AC_CODE.get((run << 4) | size) ?? 0, 8);
    writeValue(writer, value, size);
    run = 0;
  }
  if (run > 0) writer.write(AC_CODE.get(0x00) ?? 0, 8);
}

interface Scan {
  components: number[];
  first: number;
  last: number;
}

function scanHeader(scan: Scan): Uint8Array {
  const selectors = scan.components.flatMap((component) => [component + 1, 0x00]);
  return segment(0xda, [scan.components.length, ...selectors, scan.first, scan.last, 0x00]);
}

function writeDc(writer: BitWriter, diff: number): void {
  writer.write(bitSize(diff), 4);
  writeValue(writer, diff, bitSize(diff));
}

/**
 * One scan's entropy-coded data: blocks in MCU order, DC and/or one AC band
 * each, with a restart marker (and fresh DC predictors) every `restartInterval` MCUs.
 */
function scanData(scan: Scan, blocks: number[][][], restartInterval: number): number[] {
  const writer = new BitWriter();
  let predictors = scan.components.map(() => 0);
  for (let mcu = 0; mcu < (blocks[0]?.length ?? 0); mcu += 1) {
    if (restartInterval > 0 && mcu > 0 && mcu % restartInterval === 0) {
      writer.restart(mcu / restartInterval - 1);
      predictors = scan.components.map(() => 0);
    }
    scan.components.forEach((component, slot) => {
      const zz = blocks[component]?.[mcu] ?? [];
      if (scan.first === 0) writeDc(writer, (zz[0] ?? 0) - (predictors[slot] ?? 0));
      predictors[slot] = zz[0] ?? 0;
      if (scan.last > 0) writeAcBand(writer, zz, Math.max(1, scan.first), scan.last);
    });
  }
  return writer.finish();
}

function scansFor(componentCount: number, progressive: boolean): Scan[] {
  const all = Array.from({ length: componentCount }, (_, component) => component);
  if (!progressive) return [{ components: all, first: 0, last: 63 }];
  return [
    { components: all, first: 0, last: 0 },
    ...all.map((component) => ({ components: [component], first: 1, last: 5 })),
    ...all.map((component) => ({ components: [component], first: 6, last: 63 })),
  ];
}

function tables(picture: RawPicture, progressive: boolean, restartInterval: number): Uint8Array[] {
  const { width, height, planes } = picture;
  const restart =
    restartInterval > 0 ? [segment(0xdd, [restartInterval >> 8, restartInterval & 0xff])] : [];
  const frame = planes.flatMap((_, component) => [component + 1, 0x11, 0]);
  const bits = (length: number, count: number): number[] =>
    Array.from({ length: 16 }, (_, index) => (index === length - 1 ? count : 0));
  return [
    segment(0xdb, [0x00, ...new Array<number>(64).fill(QUANT)]),
    segment(progressive ? 0xc2 : 0xc0, [
      8,
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
      planes.length,
      ...frame,
    ]),
    segment(0xc4, [0x00, ...bits(4, DC_SYMBOLS.length), ...DC_SYMBOLS]),
    segment(0xc4, [0x10, ...bits(8, AC_SYMBOLS.length), ...AC_SYMBOLS]),
    ...restart,
  ];
}

/** A complete JPEG file of `picture`, with any extra segments where the options put them. */
export function encodeJpeg(picture: RawPicture, options: EncodeOptions = {}): Uint8Array {
  const { width, height, planes } = picture;
  if (width % 8 !== 0 || height % 8 !== 0)
    throw new Error('Width and height must be multiples of 8.');
  const progressive = options.progressive === true;
  const restartInterval = options.restartInterval ?? 0;
  const blocks = planes.map((_, plane) =>
    Array.from({ length: (width / 8) * (height / 8) }, (_, block) =>
      blockCoefficients(picture, plane, block % (width / 8), Math.floor(block / (width / 8)))
    )
  );
  const scans = scansFor(planes.length, progressive).flatMap((scan, index) => [
    ...(index === 1 ? (options.betweenScans ?? []) : []),
    scanHeader(scan),
    Uint8Array.from(scanData(scan, blocks, restartInterval)),
  ]);
  return Uint8Array.from(
    Buffer.concat([
      Uint8Array.from([0xff, 0xd8]),
      ...(options.header ?? []),
      ...tables(picture, progressive, restartInterval),
      ...scans,
      Uint8Array.from([0xff, 0xd9]),
      options.trailer ?? new Uint8Array(0),
    ])
  );
}
