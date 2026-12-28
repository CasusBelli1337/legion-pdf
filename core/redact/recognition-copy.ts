/**
 * The picture text recognition reads, which is not the picture that is saved.
 *
 * A solid black bar touching a line of type wrecks Tesseract's reading of the
 * words beside it: it takes the bar for letters and swallows its neighbours.
 * So recognition gets a COPY in which each bar is painted the colour of the
 * paper around it, and sees a clean gap.
 *
 * What keeps this safe is the only input: a page that is ALREADY burned. The
 * pixels under a bar were destroyed before this file runs, so there is nothing
 * here that could bring them back, and the burned picture itself – the one the
 * rebuilt page shows – is only ever read.
 */

import { decodePng, toOpaqueRgb } from './png-decode';
import { encodeRgbPng } from './png-encode';
import type { BurnedPage, PixelRect, RgbImage } from './types';

type Colour = readonly [number, number, number];

/** What a bar with no paper around it becomes: a page blacked out edge to edge. */
const WHITE: Colour = [255, 255, 255];

/** How far around a bar its background is sampled – about a millimetre at 300 DPI. */
const RING_PX = 12;

/** Shades this close count as one background, so scanner noise does not split the paper. */
const SHADE_BITS = 3;

function isInside(rects: readonly PixelRect[], x: number, y: number): boolean {
  return rects.some(
    (rect) => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
  );
}

interface Shade {
  count: number;
  sum: [number, number, number];
}

function addPixel(shades: Map<number, Shade>, image: RgbImage, x: number, y: number): void {
  const offset = (y * image.widthPx + x) * 3;
  const red = image.rgb[offset] ?? 0;
  const green = image.rgb[offset + 1] ?? 0;
  const blue = image.rgb[offset + 2] ?? 0;
  const key = ((red >> SHADE_BITS) << 16) | ((green >> SHADE_BITS) << 8) | (blue >> SHADE_BITS);
  const shade = shades.get(key) ?? { count: 0, sum: [0, 0, 0] };
  shade.count += 1;
  shade.sum[0] += red;
  shade.sum[1] += green;
  shade.sum[2] += blue;
  shades.set(key, shade);
}

/** The bar's surroundings in rows, skipping the bar itself: [y, from, to) spans. */
function ringSpans(image: RgbImage, rect: PixelRect): [y: number, from: number, to: number][] {
  const left = Math.max(0, rect.x - RING_PX);
  const right = Math.min(image.widthPx, rect.x + rect.width + RING_PX);
  const bottom = Math.min(image.heightPx, rect.y + rect.height + RING_PX);
  const spans: [number, number, number][] = [];
  for (let y = Math.max(0, rect.y - RING_PX); y < bottom; y += 1) {
    if (y < rect.y || y >= rect.y + rect.height) spans.push([y, left, right]);
    else spans.push([y, left, rect.x], [y, rect.x + rect.width, right]);
  }
  return spans;
}

/** The commonest shade around a bar, other bars left out of the count. */
function backgroundAround(image: RgbImage, rect: PixelRect, bars: readonly PixelRect[]): Colour {
  const shades = new Map<number, Shade>();
  for (const [y, from, to] of ringSpans(image, rect)) {
    for (let x = from; x < to; x += 1) {
      if (!isInside(bars, x, y)) addPixel(shades, image, x, y);
    }
  }
  let best: Shade | null = null;
  for (const shade of shades.values()) {
    if (best === null || shade.count > best.count) best = shade;
  }
  if (best === null) return WHITE;
  const { count, sum } = best;
  return [Math.round(sum[0] / count), Math.round(sum[1] / count), Math.round(sum[2] / count)];
}

function paint(image: RgbImage, rect: PixelRect, colour: Colour): void {
  for (let y = rect.y; y < Math.min(image.heightPx, rect.y + rect.height); y += 1) {
    for (let x = rect.x; x < Math.min(image.widthPx, rect.x + rect.width); x += 1) {
      image.rgb.set(colour, (y * image.widthPx + x) * 3);
    }
  }
}

/** The burned page with its bars turned to paper, as a new PNG. */
export function recognitionCopy(burned: Pick<BurnedPage, 'png' | 'bars'>): Uint8Array {
  const image = toOpaqueRgb(decodePng(burned.png));
  // Every colour is read before any bar is painted, so one bar cannot tint the next.
  const colours = burned.bars.map((bar) => backgroundAround(image, bar, burned.bars));
  burned.bars.forEach((bar, index) => paint(image, bar, colours[index] ?? WHITE));
  return encodeRgbPng(image);
}
