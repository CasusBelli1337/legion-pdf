import { PDFArray, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { encodeJpeg, segment } from './jpeg-encode.testkit';
import { pdfWithJpeg, testPicture } from './jpeg-pictures.testkit';
import { adobe, comment, jfif } from './jpeg-segments.testkit';
import { loadPdf } from './pdf-io';
import { jpegCases, jpegBefore } from './scrub-jpeg-cases.testkit';
import { jpegWithoutMetadata, stripJpegMetadata } from './scrub-jpeg';

const bytes = (...parts: (Uint8Array | number[])[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => [...part]));
const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const bare = (): Uint8Array => encodeJpeg(testPicture('ycc'), { header: [jfif()] });
/** A JPEG's bytes after SOI, for splicing a segment in front of them. */
const afterSoi = (jpeg: Uint8Array): Uint8Array => jpeg.subarray(2);

describe('pictures with nothing to strip', () => {
  it('are left alone, and the PDF reports no change', async () => {
    const clean = encodeJpeg(testPicture('ycc'), { header: [jfif(), adobe(1)] });
    expect(jpegWithoutMetadata(clean)).toBeNull();
    const document = await loadPdf(await pdfWithJpeg(clean, 'ycc'));
    expect(stripJpegMetadata(document)).toBe(0);
  });
});

describe('files the walker cannot read whole are left exactly as they are', () => {
  it.each([
    ['not a JPEG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]],
    ['a segment longer than the file', [...SOI, 0xff, 0xfe, 0x40, 0x00, 0x41, 0x42]],
    ['a marker cut off before its length', [...SOI, 0xff, 0xfe]],
    ['junk between segments', [...SOI, 0x00, 0x11, ...comment('ZQXJUNK'), ...EOI]],
  ])('%s', (_name, file) => {
    expect(jpegWithoutMetadata(Uint8Array.from(file))).toBeNull();
  });
});

describe('the parts of the file around the metadata', () => {
  it('0xFF fill bytes before a metadata marker go with the segment they pad', () => {
    const padded = bytes(SOI, [0xff, 0xff], comment('ZQXFILLQ1'), afterSoi(bare()));
    expect(jpegWithoutMetadata(padded)).toEqual(bare());
  });

  it('restart markers and stuffed bytes inside a scan do not end it', () => {
    const scan = bytes(segment(0xda, [1, 1, 0, 0, 63, 0]), [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0]);
    const tail = bytes([0x56, 0xff, 0xd1, 0x78], comment('ZQXRSTQ2'), EOI);
    expect(jpegWithoutMetadata(bytes(SOI, scan, tail))).toEqual(
      bytes(SOI, scan, [0x56, 0xff, 0xd1, 0x78], EOI)
    );
  });

  it('the restart case really has restart markers and stuffed bytes in its scan data', () => {
    const restartCase = jpegCases().find((testCase) => testCase.restartInterval > 0);
    if (restartCase === undefined) throw new Error('No case with restart markers.');
    const jpeg = Buffer.from(jpegBefore(restartCase));
    expect(jpeg.includes(Buffer.from([0xff, 0xdd])), 'DRI').toBe(true);
    expect(jpeg.includes(Buffer.from([0xff, 0xd0])), 'RST0').toBe(true);
    expect(jpeg.includes(Buffer.from([0xff, 0x00])), 'a stuffed 0xFF').toBe(true);
  });

  it('a truncated picture loses its metadata and keeps every byte it has', () => {
    const truncated = bytes(SOI, comment('ZQXCUTQ3'), afterSoi(bare()).subarray(0, -40));
    const cleaned = jpegWithoutMetadata(truncated);
    expect(cleaned).toEqual(bytes(SOI, afterSoi(bare()).subarray(0, -40)));
  });

  it('bytes after EOI are cut even when nothing else is metadata', () => {
    const withTrailer = bytes(bare(), Buffer.from('ZQXTAILQ4 appended picture'));
    expect(jpegWithoutMetadata(withTrailer)).toEqual(bare());
  });
});

describe('which PDF pictures are cleaned', () => {
  it('a JPEG whose filter is the one-entry array [/DCTDecode] is cleaned too', async () => {
    const jpeg = bytes(SOI, comment('ZQXARRAYQ5'), afterSoi(bare()));
    const document = await loadPdf(await pdfWithJpeg(jpeg, 'ycc'));
    const [ref, image] =
      document.context
        .enumerateIndirectObjects()
        .find(([, object]) => object instanceof PDFRawStream) ?? [];
    if (!(image instanceof PDFRawStream) || ref === undefined) throw new Error('No picture.');
    image.dict.set(PDFName.of('Filter'), PDFArray.withContext(document.context));
    image.dict.lookup(PDFName.of('Filter'), PDFArray).push(PDFName.of('DCTDecode'));
    expect(stripJpegMetadata(document)).toBe(1);
    const cleaned = document.context.lookup(ref);
    expect(cleaned instanceof PDFRawStream ? cleaned.contents : null).toEqual(bare());
  });
});
