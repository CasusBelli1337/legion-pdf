/**
 * The arithmetic of the render test: two pictures of one page compared pixel
 * by pixel, and a place on the page turned into the pixels that show it.
 *
 * THE THRESHOLD. Two pixels are "the same to a reader" when no colour channel
 * differs by more than `UNSEEABLE_LEVELS` of the 255 steps a screen has. Two
 * steps is under one percent of the range: no eye, screen or office printer
 * shows it, and it is the size of the rounding a renderer makes when the same
 * shape is drawn twice. Anything above it counts as a visible mark, however
 * faint – a light grey "DRAFT" is some thirty steps off white and stays. The
 * number is deliberately small: when in doubt, a mark is visible.
 */

import type { PdfRect } from '@shared/types';

/** At or below this many of 255 levels, in every channel, a difference is not a visible one. */
export const UNSEEABLE_LEVELS = 2;

/** A decoded picture of a page: 8-bit samples, row by row. */
export interface PagePicture {
  widthPx: number;
  heightPx: number;
  /** 1 = gray, 2 = gray+alpha, 3 = RGB, 4 = RGBA. */
  channels: number;
  samples: Uint8Array;
}

/** A box of whole pixels: left/top inclusive, right/bottom exclusive. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Which pixels of a page differ, visibly, between two pictures of it. */
export interface Difference {
  widthPx: number;
  heightPx: number;
  /** One byte per pixel: 1 where the pictures differ by more than the threshold. */
  marks: Uint8Array;
  /** How many pixels are marked. */
  count: number;
  /** The largest difference found in any channel, marked or not (0 = identical). */
  largest: number;
}

export class PictureMismatchError extends Error {
  override name = 'PictureMismatchError';
}

function assertComparable(before: PagePicture, after: PagePicture): void {
  const { widthPx, heightPx, channels } = before;
  if (after.widthPx !== widthPx || after.heightPx !== heightPx || after.channels !== channels) {
    throw new PictureMismatchError(
      `Two pictures of one page differ in size (${widthPx}x${heightPx} and ` +
        `${after.widthPx}x${after.heightPx}) – they cannot be compared.`
    );
  }
  const needed = widthPx * heightPx * channels;
  if (before.samples.length < needed || after.samples.length < needed) {
    throw new PictureMismatchError('A picture of the page is cut short – it cannot be compared.');
  }
}

/** How far apart one pixel of two pictures is: the largest difference in any channel. */
function apart(before: PagePicture, after: PagePicture, pixel: number): number {
  const { channels } = before;
  let worst = 0;
  for (let at = pixel * channels, end = at + channels; at < end; at += 1) {
    const delta = Math.abs((before.samples[at] ?? 0) - (after.samples[at] ?? 0));
    if (delta > worst) worst = delta;
  }
  return worst;
}

/** One byte per pixel, 1 inside a box to leave out; null when there is none. */
function skipMask(widthPx: number, pixels: number, boxes: readonly PixelBox[]): Uint8Array | null {
  if (boxes.length === 0) return null;
  const mask = new Uint8Array(pixels);
  for (const box of boxes) {
    for (let y = box.top; y < box.bottom; y += 1)
      mask.fill(1, y * widthPx + box.left, y * widthPx + box.right);
  }
  return mask;
}

/**
 * Compares two pictures of the same page. Pixels inside `ignore` (places where
 * a change is expected and allowed) are left out altogether: neither marked
 * nor counted towards the largest difference. The pictures must be the same size and
 * kind: pictures that are not cannot be compared, and that is an error, never
 * "no difference".
 */
export function difference(
  before: PagePicture,
  after: PagePicture,
  threshold: number = UNSEEABLE_LEVELS,
  ignore: readonly PixelBox[] = []
): Difference {
  const { widthPx, heightPx } = before;
  assertComparable(before, after);
  const pixels = widthPx * heightPx;
  const skipped = skipMask(widthPx, pixels, ignore);
  const marks = new Uint8Array(pixels);
  let count = 0;
  let largest = 0;
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const worst = skipped?.[pixel] === 1 ? 0 : apart(before, after, pixel);
    if (worst > largest) largest = worst;
    if (worst > threshold) {
      marks[pixel] = 1;
      count += 1;
    }
  }
  return { widthPx, heightPx, marks, count, largest };
}

/** How many marked pixels lie inside a box. */
export function marksIn(found: Difference, box: PixelBox): number {
  let total = 0;
  for (let y = box.top; y < box.bottom; y += 1) {
    const row = y * found.widthPx;
    for (let x = box.left; x < box.right; x += 1) total += found.marks[row + x] ?? 0;
  }
  return total;
}

/** How a page sits in its picture: the visible page, its /Rotate, and the picture's size. */
export interface PageFrame {
  /** The visible page: the crop box within the media box, user space. */
  crop: PdfRect;
  /** 0, 90, 180 or 270: the page's /Rotate, clockwise. */
  rotation: number;
  widthPx: number;
  heightPx: number;
}

function turned(frame: PageFrame): 0 | 90 | 180 | 270 {
  const quarter = ((Math.round(frame.rotation / 90) % 4) + 4) % 4;
  return ([0, 90, 180, 270] as const)[quarter] ?? 0;
}

/** One corner of user space as a (fractional) pixel position, the way pdf.js turns the page. */
function toPixel(frame: PageFrame, x: number, y: number): { px: number; py: number } {
  const { crop } = frame;
  const right = crop.x + crop.width;
  const top = crop.y + crop.height;
  const rotation = turned(frame);
  const sideways = rotation === 90 || rotation === 270;
  const scaleX = frame.widthPx / (sideways ? crop.height : crop.width);
  const scaleY = frame.heightPx / (sideways ? crop.width : crop.height);
  if (rotation === 0) return { px: (x - crop.x) * scaleX, py: (top - y) * scaleY };
  if (rotation === 90) return { px: (y - crop.y) * scaleX, py: (x - crop.x) * scaleY };
  if (rotation === 180) return { px: (right - x) * scaleX, py: (y - crop.y) * scaleY };
  return { px: (top - y) * scaleX, py: (right - x) * scaleY };
}

/** An edge this close to a pixel boundary is on it: the rest is rounding in the scale. */
const SNAP = 1e-6;

/**
 * The pixels a user-space box touches, grown by `pad` pixels and cut to the
 * picture. Null when nothing of it lies on the picture at all.
 */
export function pixelsOf(frame: PageFrame, box: PdfRect, pad = 0): PixelBox | null {
  if (frame.crop.width <= 0 || frame.crop.height <= 0) return null;
  const first = toPixel(frame, box.x, box.y);
  const second = toPixel(frame, box.x + box.width, box.y + box.height);
  const left = Math.max(0, Math.floor(Math.min(first.px, second.px) + SNAP) - pad);
  const top = Math.max(0, Math.floor(Math.min(first.py, second.py) + SNAP) - pad);
  const right = Math.min(frame.widthPx, Math.ceil(Math.max(first.px, second.px) - SNAP) + pad);
  const bottom = Math.min(frame.heightPx, Math.ceil(Math.max(first.py, second.py) - SNAP) + pad);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function wholePicture(frame: { widthPx: number; heightPx: number }): PixelBox {
  return { left: 0, top: 0, right: frame.widthPx, bottom: frame.heightPx };
}

export function boxesMeet(first: PixelBox, second: PixelBox): boolean {
  return (
    first.left < second.right &&
    second.left < first.right &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

/**
 * For every pixel, whose box it is in: 0 for nobody's, an owner's number
 * (from 1) when exactly one owner's boxes hold it, and `SHARED` when two or
 * more do. A mark on a pixel that is one owner's alone can only be that
 * owner's ink.
 */
export const SHARED = 0xffff;

export function ownership(
  frame: { widthPx: number; heightPx: number },
  owners: readonly (readonly PixelBox[])[]
): Uint16Array {
  const map = new Uint16Array(frame.widthPx * frame.heightPx);
  owners.forEach((boxes, index) => {
    // Past 65,534 owners the numbers run out; the rest share, which only ever errs towards doubt.
    const owner = index + 1 < SHARED ? index + 1 : SHARED;
    for (const box of boxes) {
      for (let y = box.top; y < box.bottom; y += 1) {
        const row = y * frame.widthPx;
        for (let x = box.left; x < box.right; x += 1) {
          const held = map[row + x] ?? 0;
          if (held === 0) map[row + x] = owner;
          else if (held !== owner) map[row + x] = SHARED;
        }
      }
    }
  });
  return map;
}

/** Marked pixels in a box, and how many of them are this owner's alone. */
export function inkOf(
  found: Difference,
  owned: Uint16Array,
  owner: number,
  box: PixelBox
): { marked: number; own: number } {
  let marked = 0;
  let own = 0;
  for (let y = box.top; y < box.bottom; y += 1) {
    const row = y * found.widthPx;
    for (let x = box.left; x < box.right; x += 1) {
      if (found.marks[row + x] !== 1) continue;
      marked += 1;
      if (owned[row + x] === owner) own += 1;
    }
  }
  return { marked, own };
}
