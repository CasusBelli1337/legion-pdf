import { describe, expect, it } from 'vitest';
import { encodeJpeg } from './jpeg-encode.testkit';
import {
  embeddedJpegs,
  pdfWithJpeg,
  sourceRgb,
  testPicture,
  PICTURE_SIZE,
} from './jpeg-pictures.testkit';
import { adobe, listSegments } from './jpeg-segments.testkit';
import { decodedImages, type DecodedImage } from './pdfjs-images.testkit';
import { loadPdf, savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import {
  jpegBefore,
  jpegCases,
  jpegExpectedAfter,
  type JpegCase,
} from './scrub-jpeg-cases.testkit';
import { stripJpegMetadata } from './scrub-jpeg';

interface Stripped {
  before: Uint8Array;
  after: Uint8Array;
  changed: number;
}

async function stripped(testCase: JpegCase): Promise<Stripped> {
  const before = await pdfWithJpeg(jpegBefore(testCase), testCase.model);
  const document = await loadPdf(before);
  const changed = stripJpegMetadata(document);
  return { before, after: await savePdf(document), changed };
}

async function onlyImage(pdf: Uint8Array): Promise<DecodedImage> {
  const images = await decodedImages(pdf);
  expect(images).toHaveLength(1);
  const [image] = images;
  if (image === undefined) throw new Error('pdfjs decoded no picture.');
  return image;
}

function differingBytes(a: Uint8Array, b: Uint8Array): number {
  let count = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) count += 1;
  return count;
}

function meanDifference(a: Uint8Array, b: Uint8Array): number {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return total / a.length;
}

function sourcePixels(): Uint8Array {
  return Uint8Array.from(
    Array.from({ length: PICTURE_SIZE * PICTURE_SIZE }, (_, i) =>
      sourceRgb(i % PICTURE_SIZE, Math.floor(i / PICTURE_SIZE))
    ).flat()
  );
}

describe.each(jpegCases())('stripping JPEG metadata: $name', (testCase) => {
  it('drops exactly the metadata and leaves every other byte of the picture as it was', async () => {
    const { after, changed } = await stripped(testCase);
    expect(changed).toBe(1);
    const [jpeg] = await embeddedJpegs(after);
    expect(jpeg).toBeDefined();
    const expected = jpegExpectedAfter(testCase);
    expect(listSegments(jpeg ?? new Uint8Array(0))).toEqual(listSegments(expected));
    expect(differingBytes(jpeg ?? new Uint8Array(0), expected)).toBe(0);
  });

  it('leaves no trace of the planted marker in the saved file', async () => {
    const { before, after } = await stripped(testCase);
    expect(forensicHits(before, testCase.marker), 'the marker was planted').toBeGreaterThan(0);
    expect(forensicHits(after, testCase.marker)).toBe(0);
  });

  it('decodes to the same pixels in pdf.js before and after', async () => {
    const { before, after } = await stripped(testCase);
    const [original, cleaned] = [await onlyImage(before), await onlyImage(after)];
    expect([cleaned.width, cleaned.height, cleaned.kind]).toEqual([
      original.width,
      original.height,
      original.kind,
    ]);
    expect(new Set(original.data).size, 'the picture is not blank').toBeGreaterThan(40);
    expect(differingBytes(original.data, cleaned.data)).toBe(0);
  });
});

describe('the test pictures are the pictures they claim to be', () => {
  it('a YCbCr test JPEG decodes to the source colours', async () => {
    const pdf = await pdfWithJpeg(encodeJpeg(testPicture('ycc')), 'ycc');
    expect(meanDifference((await onlyImage(pdf)).data, sourcePixels())).toBeLessThan(2);
  });

  it('a YCCK test JPEG decodes to the same colours as its CMYK twin', async () => {
    const cmyk = await pdfWithJpeg(encodeJpeg(testPicture('cmyk'), { header: [adobe(0)] }), 'cmyk');
    const ycck = await pdfWithJpeg(encodeJpeg(testPicture('ycck'), { header: [adobe(2)] }), 'ycck');
    const [a, b] = [await onlyImage(cmyk), await onlyImage(ycck)];
    expect(meanDifference(a.data, b.data)).toBeLessThan(3);
  });
});

describe('why the Adobe segment stays', () => {
  it('without it pdf.js decodes a YCCK picture in the wrong colours', async () => {
    const picture = testPicture('ycck');
    const withAdobe = await pdfWithJpeg(encodeJpeg(picture, { header: [adobe(2)] }), 'ycck');
    const without = await pdfWithJpeg(encodeJpeg(picture), 'ycck');
    const [a, b] = [await onlyImage(withAdobe), await onlyImage(without)];
    expect(meanDifference(a.data, b.data)).toBeGreaterThan(20);
  });
});
