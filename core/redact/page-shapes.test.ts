/**
 * Every shape of page a redaction meets, from the independent review of 0.10.2:
 * a red name is marked, a blue word beside it is not. The saved file is drawn
 * again and no red may be left; the blue must be.
 */

import { PDFDocument, PDFName, PDFNumber, StandardFonts, rgb } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import type { PagePicture } from '../ops/scrub-render-pixels';
import { picture } from '../ops/visible-frame.testkit';
import { applyRedactions } from './apply';
import { toOpaqueRgb } from './png-decode';
import { encodeRgbPng } from './png-encode';

interface Shape {
  name: string;
  size?: [number, number];
  media?: number[];
  crop?: number[];
  rotate?: number;
  unit?: number;
  /** Boxes and turn on the page tree, or written as references. */
  onTree?: boolean;
  byReference?: boolean;
  at?: [number, number];
  fontSize?: number;
  dpi?: number;
}

const SHAPES: Shape[] = [
  { name: 'A4', size: [595.276, 841.89] },
  { name: 'crop over the left', crop: [-100, 0, 612, 792] },
  { name: 'crop over the right', crop: [0, 0, 800, 792] },
  { name: 'crop over the top', crop: [0, 0, 612, 1000] },
  { name: 'crop over the bottom', crop: [0, -200, 612, 792] },
  { name: 'crop of the same shape, larger', crop: [0, 0, 918, 1188] },
  { name: 'crop partly off the sheet', crop: [150, 300, 900, 1000] },
  { name: 'crop inside', crop: [100, 300, 500, 600] },
  { name: 'crop corners swapped', crop: [500, 600, 100, 300] },
  { name: 'sheet corners swapped', media: [612, 792, 0, 0] },
  { name: 'sheet from below zero', media: [-100, -100, 512, 692] },
  { name: 'sheet offset, crop over it', media: [50, 50, 562, 742], crop: [0, 0, 612, 792] },
  { name: 'unit of 2', unit: 2 },
  { name: 'unit of a half', unit: 0.5 },
  { name: 'unit of 0', unit: 0 },
  { name: 'unit below 0', unit: -3 },
  { name: 'unit of 2, turned, crop over', unit: 2, rotate: 90, crop: [-50, 100, 700, 600] },
  ...[90, 180, 270, 360, 450, -90, -180, -270, 720, 45, 170, 89.9, 90.5, -45, 1, 3600090].map(
    (rotate) => ({ name: `turn of ${rotate}`, rotate })
  ),
  ...[90, 180, 270, -90, 45].map((rotate) => ({
    name: `turn of ${rotate}, crop over`,
    rotate,
    crop: [-100, 100, 500, 1000],
  })),
  ...[90, 180, 270].map((rotate) => ({
    name: `turn of ${rotate}, crop inside`,
    rotate,
    crop: [100, 300, 500, 600],
  })),
  { name: 'all from the tree', onTree: true, crop: [50, 200, 550, 700], rotate: 90 },
  { name: 'all by reference', byReference: true, crop: [50, 200, 550, 700], rotate: 90 },
  {
    name: 'references from the tree, crop over',
    onTree: true,
    byReference: true,
    crop: [-50, 200, 550, 900],
    rotate: 180,
  },
  { name: 'very large', size: [14400, 14400], at: [7000, 7000], fontSize: 200, dpi: 10 },
  { name: 'very small', size: [30, 20], at: [2, 5], fontSize: 3, dpi: 300 },
  {
    name: 'fractions throughout',
    size: [611.37, 791.83],
    crop: [10.13, 20.77, 590.41, 770.19],
    rotate: 90,
    dpi: 150,
  },
  { name: 'fractions and a unit', size: [611.37, 791.83], unit: 1.37, dpi: 150 },
];

interface Paper {
  size: [number, number];
  at: [number, number];
}
const PLAIN: Paper & { fontSize: number; rotate: number; unit: number } = {
  size: [612, 792],
  at: [200, 400],
  fontSize: 14,
  rotate: 0,
  unit: 1,
};

async function sheet(shape: Shape) {
  const { size, at, fontSize, media, crop, rotate, unit, onTree, byReference } = {
    ...PLAIN,
    ...shape,
  };
  const [x, y] = at;
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage(size);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Quillfeather', { x, y, size: fontSize, font, color: rgb(1, 0, 0) });
  page.drawText('KEEP', { x, y: y + fontSize * 3, size: fontSize, font, color: rgb(0, 0, 1) });
  if (onTree) page.node.delete(PDFName.MediaBox);
  const target = onTree ? doc.catalog.Pages() : page.node;
  const stored = (value: PDFObject): PDFObject =>
    byReference ? doc.context.register(value) : value;
  const box = (corners: number[]) =>
    stored(doc.context.obj(corners.map((corner) => stored(PDFNumber.of(corner)))));
  target.set(PDFName.MediaBox, box(media ?? [0, 0, ...size]));
  if (crop) target.set(PDFName.CropBox, box(crop));
  target.set(PDFName.Rotate, stored(PDFNumber.of(rotate)));
  page.node.set(PDFName.of('UserUnit'), PDFNumber.of(unit));
  const width = font.widthOfTextAtSize('Quillfeather', fontSize) + fontSize * 0.6;
  const rect = { x: x - fontSize * 0.3, y: y - fontSize * 0.4, width, height: fontSize * 1.6 };
  return { bytes: await doc.save({ useObjectStreams: false }), rect };
}

/** Pixels clearly red, and clearly blue. */
function inks({ samples, channels }: PagePicture): { red: number; blue: number } {
  let red = 0;
  let blue = 0;
  for (let i = 0; i < samples.length; i += channels) {
    const [r = 0, g = 0, b = 0] = samples.subarray(i, i + 3);
    if (r > g + 60 && r > b + 60) red += 1;
    if (b > g + 60 && b > r + 60) blue += 1;
  }
  return { red, blue };
}

async function redact(shape: Shape) {
  const { bytes, rect } = await sheet(shape);
  const { dpi = 100 } = shape;
  const source = await picture(bytes, dpi);
  const { result } = await applyRedactions(
    bytes,
    { dpi, reOcr: false, verifyStrings: [], boxes: [{ id: 'mark', page: 1, rect }] },
    {
      rasterize: async () => ({ ...source, png: encodeRgbPng(toOpaqueRgb(source)) }),
      render: nodeRenderPort,
    }
  );
  return { before: inks(source), after: inks(await picture(result.bytes, dpi)), result };
}

describe('a redaction destroys the marked name on every shape of page', () => {
  it.each(SHAPES)('$name', async (shape) => {
    const { before, after, result } = await redact(shape);
    expect(before.red).toBeGreaterThan(20);
    expect(result.detail.verified).toBe(true);
    expect(after.red).toBe(0);
    expect(after.blue).toBeGreaterThan(before.blue / 3);
  });

  it.each([
    { name: 'crop wholly off the sheet', crop: [700, 800, 900, 1000] },
    { name: 'empty crop', crop: [100, 100, 100, 500] },
  ])('refuses the page rather than guess: $name', async (shape) => {
    await expect(redact(shape)).rejects.toThrow(/^Page 1 has no usable visible area/);
  });
});
