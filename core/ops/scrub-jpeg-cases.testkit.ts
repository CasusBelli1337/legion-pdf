/**
 * TEST SUPPORT ONLY – never imported by shipping code.
 *
 * The JPEGs the metadata stripper must clean without changing a pixel: one per
 * way real cameras, phones and editors write metadata, each in the colour
 * model that producer uses. Every case says what each segment must become, so
 * a test can build the exact bytes the stripped picture must have.
 */

import { encodeJpeg } from './jpeg-encode.testkit';
import { testPicture, type PictureModel } from './jpeg-pictures.testkit';
import {
  adobe,
  comment,
  exif,
  iccProfile,
  jfif,
  jfxxThumbnail,
  multiPicture,
  photoshopIptc,
  placeholderProfile,
  vendorApp,
  xmp,
} from './jpeg-segments.testkit';

export interface HeaderSegment {
  before: Uint8Array;
  /** What the stripped picture holds in its place: the same bytes, trimmed bytes, or nothing. */
  after: Uint8Array | null;
}

export interface JpegCase {
  name: string;
  model: PictureModel;
  progressive: boolean;
  /** Planted in every segment the stripper must drop. */
  marker: string;
  header: HeaderSegment[];
  betweenScans: Uint8Array[];
  trailer: Uint8Array | null;
  restartInterval: number;
}

const keep = (bytes: Uint8Array): HeaderSegment => ({ before: bytes, after: bytes });
const drop = (bytes: Uint8Array): HeaderSegment => ({ before: bytes, after: null });
const ARTIST = 'Daniel R. Ashford';
const VENDOR_APPS = [0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xef];

function jpegCase(
  fields: Partial<JpegCase> & Pick<JpegCase, 'name' | 'model' | 'marker'>
): JpegCase {
  return {
    progressive: false,
    header: [],
    betweenScans: [],
    trailer: null,
    restartInterval: 0,
    ...fields,
  };
}

/** The colour segments a decoder reads, beside the metadata a producer of that kind writes. */
function colourCases(profile: Uint8Array): JpegCase[] {
  const icc = (parts: number): HeaderSegment[] => iccProfile(profile, parts).map(keep);
  return [
    jpegCase({
      name: 'Adobe CMYK (transform 0), stored inverted',
      model: 'cmyk',
      marker: 'ZQXCMYKQ2',
      header: [drop(xmp('ZQXCMYKQ2')), ...icc(1), keep(adobe(0))],
    }),
    jpegCase({
      name: 'Adobe YCCK (transform 2)',
      model: 'ycck',
      marker: 'ZQXYCCKQ3',
      header: [drop(photoshopIptc(`${ARTIST} ZQXYCCKQ3`)), keep(adobe(2))],
    }),
    jpegCase({
      name: 'ICC profile split over two APP2 segments, next to a Multi-Picture APP2',
      model: 'ycc',
      marker: 'ZQXICCQ4',
      header: [keep(jfif()), ...icc(2), drop(multiPicture('ZQXICCQ4'))],
    }),
    jpegCase({
      name: 'progressive Adobe YCCK',
      model: 'ycck',
      progressive: true,
      marker: 'ZQXPYCCKQ6',
      header: [drop(comment('ZQXPYCCKQ6')), keep(adobe(2))],
    }),
    jpegCase({
      name: 'Photoshop IPTC (APP13) with Adobe transform 1',
      model: 'ycc',
      marker: 'ZQXIPTCQ8',
      header: [keep(jfif()), drop(photoshopIptc(`${ARTIST} ZQXIPTCQ8`)), keep(adobe(1))],
    }),
  ];
}

/** Every case. `profile` is the ICC profile planted where a case has one. */
export function jpegCases(profile: Uint8Array = placeholderProfile()): JpegCase[] {
  return [...carrierCases(), ...colourCases(profile)];
}

/** Metadata in each place a camera, phone or editor puts it. */
function carrierCases(): JpegCase[] {
  return [
    jpegCase({
      name: 'camera EXIF with Orientation 6 and an Artist',
      model: 'ycc',
      marker: 'ZQXEXIFQ1',
      header: [keep(jfif()), drop(exif(`${ARTIST} ZQXEXIFQ1`))],
    }),
    jpegCase({
      name: 'progressive, with a comment between scans and a video after EOI',
      model: 'ycc',
      progressive: true,
      marker: 'ZQXPROGQ5',
      header: [keep(jfif()), drop(exif(`${ARTIST} ZQXPROGQ5`, 8))],
      betweenScans: [comment('ZQXPROGQ5')],
      trailer: Buffer.from('\0\0\0\x18ftypmp42 ZQXPROGQ5 motion photo'),
    }),
    jpegCase({
      name: 'grayscale with XMP and a comment',
      model: 'gray',
      marker: 'ZQXXMPQ7',
      header: [keep(jfif()), drop(xmp('ZQXXMPQ7')), drop(comment(`${ARTIST} ZQXXMPQ7`))],
    }),
    jpegCase({
      name: 'JFIF and JFXX thumbnails and every vendor APPn',
      model: 'ycc',
      marker: 'ZQXAPPNQ9',
      header: [
        { before: jfif(4), after: jfif() },
        drop(jfxxThumbnail('ZQXAPPNQ9')),
        ...VENDOR_APPS.map((marker) => drop(vendorApp(marker, `Vendor ZQXAPPNQ9`))),
      ],
    }),
    jpegCase({
      name: 'two EXIF blocks, as some editors leave them',
      model: 'ycc',
      marker: 'ZQXTWOQ11',
      header: [keep(jfif()), drop(exif(`${ARTIST} ZQXTWOQ11`, 6)), drop(exif('ZQXTWOQ11', 1))],
    }),
    jpegCase({
      name: 'camera JPEG without JFIF, with restart markers in the scan data',
      model: 'ycc',
      // An interval of 1 is also what makes this picture's scan data hold a stuffed 0xFF00.
      restartInterval: 1,
      marker: 'ZQXRSTQ10',
      header: [drop(exif(`${ARTIST} ZQXRSTQ10`, 1)), drop(multiPicture('ZQXRSTQ10'))],
    }),
  ];
}

/** The JPEG as the producer wrote it. */
export function jpegBefore(testCase: JpegCase): Uint8Array {
  return encodeJpeg(testPicture(testCase.model), {
    progressive: testCase.progressive,
    restartInterval: testCase.restartInterval,
    header: testCase.header.map((entry) => entry.before),
    betweenScans: testCase.betweenScans,
    ...(testCase.trailer === null ? {} : { trailer: testCase.trailer }),
  });
}

/** The exact bytes the stripped JPEG must have: the same picture with only the kept segments. */
export function jpegExpectedAfter(testCase: JpegCase): Uint8Array {
  return encodeJpeg(testPicture(testCase.model), {
    progressive: testCase.progressive,
    restartInterval: testCase.restartInterval,
    header: testCase.header
      .map((entry) => entry.after)
      .filter((bytes): bytes is Uint8Array => bytes !== null),
  });
}
