/**
 * The proof on the PICTURE: no ink of a marked word shows outside the marks.
 *
 * The burned raster is the page's own raster with the marks painted black, so
 * what is legible around a mark afterwards is exactly the ink that was around
 * it before. Two questions are asked of the pixels, per marked search hit:
 *
 *  1. Is there ink inside the hit's own letter boxes that no mark covers?
 *     (A mark dragged smaller, or one that slid off its word.)
 *  2. Does ink of the hit's letters run on past the end of a mark? A letter cut
 *     through by a mark's edge is one connected shape, part inside, part out –
 *     found by following the ink from inside the hit along the line of text.
 *     Ink inside ANOTHER letter's box belongs to that letter and is left alone,
 *     so the next word is never mistaken for a leak.
 *
 * It reads pixels only: it holds whether or not any text reader understood the
 * page, which is what makes it independent of the geometry it is checking.
 */

import type { PdfRect } from '@shared/types';
import type { MarkedInstance } from './coverage';
import { pdfRectToPixels } from './geometry';
import { decodePng, toOpaqueRgb } from './png-decode';
import type { PageRaster, PixelRect, RgbImage } from './types';

/** Thrown when ink of a marked hit is outside the marks. Nothing has been handed over. */
export class RedactionInkError extends Error {
  readonly code = 'REDACTION_INK_OUTSIDE';
  constructor(
    readonly page: number,
    readonly text: string
  ) {
    super(
      `The redaction was NOT applied: on page ${page} part of "${text}" would still be visible ` +
        'outside its black box. An underline or a touching letter may reach past it. The ' +
        'original document was not changed. Make the mark larger, or delete it and draw a box ' +
        'over the text by hand, then apply again.'
    );
    this.name = 'RedactionInkError';
  }
}

/**
 * Thrown when a hit no text reader could find shows no ink where its boxes
 * are: nothing confirms the mark sits on the text it names.
 */
export class RedactionUnprovenError extends Error {
  readonly code = 'REDACTION_UNPROVEN';
  constructor(
    readonly page: number,
    readonly text: string
  ) {
    super(
      `The redaction was NOT applied: on page ${page} nothing could confirm that the mark for ` +
        `"${text}" sits on that text. The original document was not changed. Delete that mark ` +
        'and draw a box over the text by hand, then apply again.'
    );
    this.name = 'RedactionUnprovenError';
  }
}

export interface PageFrame {
  userUnit?: number;
  rotation: number;
  crop: PdfRect;
}

/** How unlike the paper a pixel must be to be ink (0–255 of brightness). */
const CONTRAST = 80;
/** Stray pixels fewer than this (at 300 dpi) are the soft edge of a letter, not a letter. */
const LEAK_PIXELS_AT_300 = 10;
/** The middle of a glyph cell, where every letter has ink: fractions of the cell's height. */
const BAND_LOW = 0.3;
const BAND_HIGH = 0.65;

function brightness(image: RgbImage, x: number, y: number): number {
  const at = (y * image.widthPx + x) * 3;
  return (
    ((image.rgb[at] ?? 0) * 299 + (image.rgb[at + 1] ?? 0) * 587 + (image.rgb[at + 2] ?? 0) * 114) /
    1000
  );
}

/** The commonest brightness in a region: the paper (or the shading) the text sits on. */
function paperOf(image: RgbImage, region: PixelRect): number {
  const buckets = new Uint32Array(16);
  for (let y = region.y; y < region.y + region.height; y += 2) {
    for (let x = region.x; x < region.x + region.width; x += 2) {
      buckets[brightness(image, x, y) >> 4] = (buckets[brightness(image, x, y) >> 4] ?? 0) + 1;
    }
  }
  let best = 15;
  buckets.forEach((count, index) => {
    if (count > (buckets[best] ?? 0)) best = index;
  });
  return best * 16 + 8;
}

function inAny(rects: readonly PixelRect[], x: number, y: number): boolean {
  return rects.some(
    (rect) => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
  );
}

function grow(rect: PdfRect, by: number): PdfRect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

/** The x-height band of a hit's box, reaching `reach` past both ends along the line of text. */
function bandOf(quad: PdfRect, reach: number, turned: boolean): PdfRect {
  if (turned) {
    const low = quad.x + quad.width * (1 - BAND_HIGH);
    return {
      x: low,
      y: quad.y - reach,
      width: quad.width * (BAND_HIGH - BAND_LOW),
      height: quad.height + reach * 2,
    };
  }
  return {
    x: quad.x - reach,
    y: quad.y + quad.height * BAND_LOW,
    width: quad.width + reach * 2,
    height: quad.height * (BAND_HIGH - BAND_LOW),
  };
}

function overlap(a: PdfRect, b: PdfRect): PdfRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

interface Scene {
  image: RgbImage;
  toPixels(rect: PdfRect): PixelRect | null;
  marks: PixelRect[];
  others: PixelRect[];
}

/** Ink connected to the ink in `seed`, followed inside `region`; counts what lies in `band` outside the marks. */
function followInk(scene: Scene, region: PixelRect, seed: PixelRect, band: PixelRect): number {
  const { image, marks, others } = scene;
  const paper = paperOf(image, region);
  const isInk = (x: number, y: number): boolean =>
    Math.abs(brightness(image, x, y) - paper) >= CONTRAST;
  const seen = new Uint8Array(region.width * region.height);
  const queue: number[] = [];
  const visit = (x: number, y: number): void => {
    if (!inAny([region], x, y)) return;
    const at = (y - region.y) * region.width + (x - region.x);
    if (seen[at] === 1 || !isInk(x, y)) return;
    seen[at] = 1;
    queue.push(x, y);
  };
  for (let y = seed.y; y < seed.y + seed.height; y += 1) {
    for (let x = seed.x; x < seed.x + seed.width; x += 1) visit(x, y);
  }
  const leaks = (x: number, y: number): boolean =>
    inAny([band], x, y) && !inAny(marks, x, y) && !inAny(others, x, y);
  let leaked = 0;
  while (queue.length > 0) {
    const y = queue.pop() ?? 0;
    const x = queue.pop() ?? 0;
    if (leaks(x, y)) leaked += 1;
    for (const [dx, dy] of NEIGHBOURS) visit(x + dx, y + dy);
  }
  return leaked;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** Ink inside the hit's own box that no mark covers. */
function inkLeftInside(scene: Scene, cell: PixelRect): number {
  const paper = paperOf(scene.image, cell);
  let leaked = 0;
  for (let y = cell.y; y < cell.y + cell.height; y += 1) {
    for (let x = cell.x; x < cell.x + cell.width; x += 1) {
      if (inAny(scene.marks, x, y)) continue;
      if (Math.abs(brightness(scene.image, x, y) - paper) >= CONTRAST) leaked += 1;
    }
  }
  return leaked;
}

/** Ink anywhere inside the hit's own boxes, covered or not: is there anything there at all? */
function inkAt(scene: Scene, instance: MarkedInstance): number {
  let ink = 0;
  for (const quad of instance.quads) {
    const cell = scene.toPixels(quad);
    if (cell !== null) ink += inkLeftInside({ ...scene, marks: [] }, cell);
  }
  return ink;
}

function leakOf(scene: Scene, instance: MarkedInstance, dpi: number): number {
  let leaked = 0;
  for (const quad of instance.quads) {
    const reach = (instance.turned ? quad.width : quad.height) * 0.5;
    const band = bandOf(quad, reach, instance.turned);
    const seedRect = overlap(band, quad);
    const region = scene.toPixels(grow(quad, reach));
    const seed = seedRect === null ? null : scene.toPixels(seedRect);
    const bandPx = scene.toPixels(band);
    // One pixel in from the edge: the neighbouring letter's soft edge is not this hit's ink.
    const cell = scene.toPixels(grow(quad, -72 / dpi));
    if (cell !== null) leaked += inkLeftInside(scene, cell);
    if (region !== null && seed !== null && bandPx !== null) {
      leaked += followInk(scene, region, seed, bandPx);
    }
  }
  return leaked;
}

/**
 * Throw when any marked hit on this page would leave ink outside the marks.
 * `image` is the page's raster BEFORE the burn; `marks` are every mark on the page.
 */
export function assertNoInkOutsideMarks(
  page: number,
  image: RgbImage,
  frame: PageFrame,
  marks: readonly PdfRect[],
  instances: readonly MarkedInstance[],
  dpi: number
): void {
  const toPixels = (rect: PdfRect): PixelRect | null => {
    if (rect.width <= 0 || rect.height <= 0) return null;
    try {
      return pdfRectToPixels(
        rect,
        frame.rotation,
        frame.crop,
        image.widthPx,
        image.heightPx,
        (dpi / 72) * (frame.userUnit ?? 1)
      );
    } catch {
      // A box wholly off the page has no pixels to look at.
      return null;
    }
  };
  const markPixels = marks.map(toPixels).filter((rect): rect is PixelRect => rect !== null);
  const allowed = LEAK_PIXELS_AT_300 * (dpi / 300) ** 2;
  for (const instance of instances) {
    if (instance.page !== page) continue;
    const others = instance.others.map(toPixels).filter((rect): rect is PixelRect => rect !== null);
    const scene: Scene = { image, toPixels, marks: markPixels, others };
    if (leakOf(scene, instance, dpi) > allowed) throw new RedactionInkError(page, instance.text);
    // No text reader found this hit; if its boxes hold no ink either, nothing vouches for the mark.
    if (!instance.located && inkAt(scene, instance) <= allowed) {
      throw new RedactionUnprovenError(page, instance.text);
    }
  }
}

/** The same proof on the renderer's PNG; the picture is only decoded when the page has a search hit on it. */
export function assertRasterKeepsNoInk(
  page: number,
  raster: PageRaster,
  frame: PageFrame,
  marks: readonly PdfRect[],
  instances: readonly MarkedInstance[],
  dpi: number
): void {
  if (!instances.some((instance) => instance.page === page)) return;
  assertNoInkOutsideMarks(page, toOpaqueRgb(decodePng(raster.png)), frame, marks, instances, dpi);
}
