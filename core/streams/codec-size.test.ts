/**
 * The size a JPEG, JPEG 2000 or JBIG2 picture's own header claims. Every
 * header here is a few dozen bytes built by hand, many of them lying about
 * their size; nothing large is ever built.
 */

import { describe, expect, it } from 'vitest';
import {
  codestream,
  endOfStripe,
  genericRegion,
  jbig2,
  jp2,
  jpeg,
  pageInformation,
} from './codec-headers.testkit';
import { headerBytes, isSizedCodec, jbig2Bytes, jpegBytes, jpxBytes } from './codec-size';

describe('jpegBytes', () => {
  it('reads the frame header past the JFIF and table segments', () => {
    expect(jpegBytes(jpeg({ width: 100, height: 50 }))).toBe(100 * 50 * 3);
    expect(jpegBytes(jpeg({ width: 100, height: 50, components: 1 }))).toBe(5_000);
  });

  it('believes a header that claims 60,000 x 60,000, whatever the file is', () => {
    expect(jpegBytes(jpeg({ width: 60_000, height: 60_000 }))).toBe(60_000 * 60_000 * 3);
  });

  it('reads a progressive frame as well as a baseline one', () => {
    expect(jpegBytes(jpeg({ width: 300, height: 200, frame: 0xc2 }))).toBe(180_000);
  });

  it('takes the height from a DNL segment when the frame leaves it at 0', () => {
    expect(jpegBytes(jpeg({ width: 1_000, height: 0, dnlHeight: 50_000, components: 1 }))).toBe(
      50_000_000
    );
  });

  it('answers null for something that is not a JPEG, or one with no frame', () => {
    expect(jpegBytes(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    const cut = jpeg({ width: 10, height: 10 }).subarray(0, 30);
    expect(jpegBytes(cut)).toBeNull();
  });
});

describe('jpxBytes', () => {
  it('reads a bare codestream by its SIZ marker, less the image offsets', () => {
    expect(jpxBytes(codestream({ width: 400, height: 300 }))).toBe(400 * 300 * 3);
    expect(jpxBytes(codestream({ width: 400, height: 300, offsetX: 1_000, offsetY: 9 }))).toBe(
      360_000
    );
  });

  it('believes a codestream that claims 40,000 x 40,000', () => {
    expect(jpxBytes(codestream({ width: 40_000, height: 40_000, components: 1 }))).toBe(1.6e9);
  });

  it('holds a JP2 file to the larger of its image header and its codestream', () => {
    const small = { width: 10, height: 10 };
    const large = { width: 20_000, height: 20_000 };
    expect(jpxBytes(jp2(large, small))).toBe(20_000 * 20_000 * 3);
    expect(jpxBytes(jp2(small, large))).toBe(20_000 * 20_000 * 3);
    expect(jpxBytes(jp2(small, small))).toBe(300);
  });

  it('answers null when there is no size to read', () => {
    expect(jpxBytes(Uint8Array.from([0, 0, 0, 12, 0x6a, 0x50, 0x20, 0x20]))).toBeNull();
  });
});

describe('jbig2Bytes', () => {
  it('measures the page at one bit per pixel', () => {
    const scan = jbig2([pageInformation(2_550, 3_300), genericRegion(2_550, 3_300)]);
    expect(jbig2Bytes(scan)).toBe(Math.ceil(2_550 / 8) * 3_300);
  });

  it('believes a page that claims a million pixels a side', () => {
    expect(jbig2Bytes(jbig2([pageInformation(1_000_000, 1_000_000)]))).toBe(125e9);
  });

  it('counts a region larger than the page it is on', () => {
    const lying = jbig2([pageInformation(10, 10), genericRegion(80_000, 80_000)]);
    expect(jbig2Bytes(lying)).toBe(10_000 * 80_000);
  });

  it('reads the shared segments too, and a stream that keeps its file header', () => {
    const globals = jbig2([genericRegion(64_000, 64_000)]);
    const page = jbig2([pageInformation(10, 10)], true);
    expect(jbig2Bytes(globals, page)).toBe(8_000 * 64_000);
    expect(jbig2Bytes(page)).toBe(2 * 10);
  });

  it('makes a striped page as tall as its stripes reach', () => {
    const striped = jbig2([pageInformation(800, 0xffffffff), endOfStripe(99_999)]);
    expect(jbig2Bytes(striped)).toBe(100 * 100_000);
  });

  it('stops at a segment whose length is unknown, having read its size', () => {
    const open = jbig2([
      pageInformation(8, 8),
      { ...genericRegion(8, 8), unknownLength: true },
      genericRegion(80_000, 80_000),
    ]);
    expect(jbig2Bytes(open)).toBe(8);
  });

  it('answers null for data with no segment in it', () => {
    expect(jbig2Bytes(Uint8Array.from([1, 2, 3]))).toBeNull();
  });
});

describe('headerBytes', () => {
  it('reads each codec under every name pdf.js accepts, and nothing else', () => {
    const picture = jpeg({ width: 10, height: 10 });
    expect(headerBytes('DCTDecode', picture)).toBe(300);
    expect(headerBytes('DCT', picture)).toBe(300);
    expect(headerBytes('JPXDecode', codestream({ width: 10, height: 10 }))).toBe(300);
    expect(headerBytes('FlateDecode', picture)).toBeNull();
    expect(isSizedCodec('JBIG2Decode')).toBe(true);
    expect(isSizedCodec('CCITTFaxDecode')).toBe(false);
  });

  it('reads a JBIG2 picture with its shared segments', () => {
    const globals = jbig2([genericRegion(64_000, 64_000)]);
    expect(headerBytes('JBIG2Decode', jbig2([pageInformation(8, 8)]), globals)).toBe(512_000_000);
  });
});
