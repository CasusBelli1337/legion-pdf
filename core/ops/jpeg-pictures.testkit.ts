/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * Fictional test pictures in each colour model a JPEG can store, and a PDF
 * that shows one the way real producers embed it.
 */

import {
  PDFName,
  PDFRawStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import type { RawPicture } from './jpeg-encode.testkit';
import { createPdf, loadPdf, savePdf } from './pdf-io';

/** gray, YCbCr (JFIF), CMYK and YCCK (both Adobe, stored inverted as Photoshop does). */
export type PictureModel = 'gray' | 'ycc' | 'cmyk' | 'ycck';

export const PICTURE_SIZE = 32;

type Rgb = [number, number, number];

/** Two ramps and a checkerboard: a channel swap, a colour shift or a rotation all show. */
export function sourceRgb(x: number, y: number): Rgb {
  const ramp = (value: number): number => Math.round((value * 255) / (PICTURE_SIZE - 1));
  return [ramp(x), ramp(y), ((x >> 3) + (y >> 2)) % 2 === 0 ? 220 : 40];
}

function toYcc([r, g, b]: Rgb): Rgb {
  return [
    0.299 * r + 0.587 * g + 0.114 * b,
    -0.168736 * r - 0.331264 * g + 0.5 * b + 128,
    0.5 * r - 0.418688 * g - 0.081312 * b + 128,
  ];
}

/** Photoshop stores CMYK inverted (0 = full ink); black ink only in the left quarter. */
function storedCmyk(x: number, y: number): number[] {
  return [...sourceRgb(x, y), x < PICTURE_SIZE / 4 ? 255 - 96 : 255];
}

/** YCCK is the inverted CMY run through the YCbCr transform, with K stored beside it. */
function storedYcck(x: number, y: number): number[] {
  const [c, m, yellow, k] = storedCmyk(x, y);
  return [...toYcc([255 - (c ?? 0), 255 - (m ?? 0), 255 - (yellow ?? 0)]), k ?? 0];
}

const SAMPLES: Record<PictureModel, (x: number, y: number) => number[]> = {
  gray: (x, y) => [toYcc(sourceRgb(x, y))[0]],
  ycc: (x, y) => toYcc(sourceRgb(x, y)),
  cmyk: storedCmyk,
  ycck: storedYcck,
};

/** The test picture's planes in `model`, ready for the encoder. */
export function testPicture(model: PictureModel): RawPicture {
  const size = PICTURE_SIZE;
  const componentCount = SAMPLES[model](0, 0).length;
  const planes = Array.from({ length: componentCount }, () => new Uint8Array(size * size));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      SAMPLES[model](x, y).forEach((value, plane) => {
        const target = planes[plane];
        if (target) target[y * size + x] = Math.max(0, Math.min(255, Math.round(value)));
      });
    }
  }
  return { width: size, height: size, planes };
}

const COLOR_SPACE: Record<PictureModel, string> = {
  gray: 'DeviceGray',
  ycc: 'DeviceRGB',
  cmyk: 'DeviceCMYK',
  ycck: 'DeviceCMYK',
};

/**
 * A one-page PDF showing the JPEG at one point per pixel. Four-component
 * pictures get /Decode [1 0 ...], the way Acrobat and pdf-lib embed
 * Photoshop's inverted CMYK.
 */
export async function pdfWithJpeg(jpeg: Uint8Array, model: PictureModel): Promise<Uint8Array> {
  const document = await createPdf();
  const isFourComponent = COLOR_SPACE[model] === 'DeviceCMYK';
  const image = document.context.stream(jpeg, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: PICTURE_SIZE,
    Height: PICTURE_SIZE,
    ColorSpace: COLOR_SPACE[model],
    BitsPerComponent: 8,
    Filter: 'DCTDecode',
    ...(isFourComponent ? { Decode: [1, 0, 1, 0, 1, 0, 1, 0] } : {}),
  });
  const page = document.addPage([PICTURE_SIZE, PICTURE_SIZE]);
  page.node.setXObject(PDFName.of('Im0'), document.context.register(image));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(PICTURE_SIZE, 0, 0, PICTURE_SIZE, 0, 0),
    drawObject('Im0'),
    popGraphicsState()
  );
  return savePdf(document);
}

/** The stored bytes of every DCTDecode picture in the file. */
export async function embeddedJpegs(pdf: Uint8Array): Promise<Uint8Array[]> {
  const document = await loadPdf(pdf);
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream)
    .filter((stream) => stream.dict.get(PDFName.of('Filter')) === PDFName.of('DCTDecode'))
    .map((stream) => stream.contents);
}
