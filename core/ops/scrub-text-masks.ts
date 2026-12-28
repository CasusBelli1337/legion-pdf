/**
 * A picture whose soft mask is zero everywhere is fully transparent: no reader
 * shows a pixel of it, yet its bytes travel with the file. This reads the mask
 * and answers only when every sample is provably zero. A mask that cannot be
 * decoded, is cut short, or maps zero to opaque through `/Decode` is not
 * called invisible: the picture stays.
 */

import { PDFArray, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { decodeCapped, throwIfTooLarge } from '@core/streams/decode-capped';
import type { PDFDict } from 'pdf-lib';

/** Above this many mask bytes the mask is not read; no page-sized picture comes near it. */
const MAX_MASK_BYTES = 256 * 1024 * 1024;

/** A mask is shared by every page that draws its picture, so it is read once. */
const KNOWN = new WeakMap<PDFRawStream, boolean>();

function numberAt(dict: PDFDict, key: string): number {
  return dict.lookupMaybe(PDFName.of(key), PDFNumber)?.asNumber() ?? 0;
}

/** `/Decode [1 0]` turns the zeros into "fully opaque". */
function inverted(dict: PDFDict): boolean {
  const decode = dict.lookupMaybe(PDFName.of('Decode'), PDFArray);
  if (decode === undefined) return false;
  const low = decode.lookupMaybe(0, PDFNumber)?.asNumber();
  const high = decode.lookupMaybe(1, PDFNumber)?.asNumber();
  return decode.size() !== 2 || low !== 0 || high !== 1;
}

function everySampleZero(mask: PDFRawStream): boolean {
  const { dict } = mask;
  if (dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() !== 'Image') return false;
  const rowBytes = Math.ceil((numberAt(dict, 'Width') * numberAt(dict, 'BitsPerComponent')) / 8);
  const expected = rowBytes * numberAt(dict, 'Height');
  if (!(expected > 0) || expected > MAX_MASK_BYTES || inverted(dict)) return false;
  const samples = decodeCapped(mask);
  if (samples.length < expected) return false;
  for (let index = 0; index < expected; index += 1) {
    if (samples[index] !== 0) return false;
  }
  return true;
}

/** True only when the picture's `/SMask` is an image whose every sample is zero. */
export function maskedToNothing(image: PDFDict): boolean {
  try {
    const mask = image.lookup(PDFName.of('SMask'));
    if (!(mask instanceof PDFRawStream)) return false;
    const known = KNOWN.get(mask);
    if (known !== undefined) return known;
    // Remembered before the read, so a mask that throws is not read again on every page.
    KNOWN.set(mask, false);
    const zero = everySampleZero(mask);
    KNOWN.set(mask, zero);
    return zero;
  } catch (error) {
    throwIfTooLarge(error);
    return false;
  }
}
