import { PDFDocument, PDFDict, PDFName, PDFRawStream, rgb } from 'pdf-lib';
import { it, expect, vi } from 'vitest';
import { picture } from '../ops/visible-frame.testkit';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { decodeCapped } from '../streams/decode-capped';
import { applyRedactions } from './apply';
import * as burn from './burn';
import { encodeRgbPng } from './png-encode';
import { toOpaqueRgb } from './png-decode';

async function savedSamples(bytes: Uint8Array) {
  const page = (await PDFDocument.load(bytes)).getPage(0);
  const objects = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
  const [ref] = objects?.values() ?? [];
  const image = page.doc.context.lookup(ref);
  if (!(image instanceof PDFRawStream)) throw new Error('Missing photo.');
  return decodeCapped(image);
}

async function letter() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const rect = { x: 30, y: 0, width: 12, height: 2.2 };
  page.drawRectangle({ ...rect, color: rgb(0.7, 0, 0) });
  const source = await doc.save();
  const photo = await picture(source, 300);
  expect(photo.heightPx).toBe(3301);
  // The first row of ink is the one lost by stretching to 3301. Ink reaches the last row too.
  for (const row of [3290, 3299]) {
    const i = 4 * (row * 2550 + 130);
    expect(photo.samples[i]).toBeGreaterThan(0);
    expect(photo.samples[i + 1]).toBeLessThan(255);
  }
  const options = {
    dpi: 300,
    reOcr: false,
    verifyStrings: [],
    boxes: [{ id: 'mark', page: 1, rect }],
  };
  const rasterize = async () => ({ ...photo, png: encodeRgbPng(toOpaqueRgb(photo)) });
  return applyRedactions(source, options, { rasterize, render: nodeRenderPort });
}

it('burns the whole mark on the last rows of Letter at 300 dpi, including the top edge', async () => {
  const { result } = await letter();
  const samples = await savedSamples(result.bytes);
  expect(samples.length).toBe(2550 * 3301 * 3);
  for (let row = 3290; row < 3301; row++) {
    const start = (row * 2550 + 125) * 3;
    expect(samples.subarray(start, start + 50 * 3).every((n) => n === 0)).toBe(true);
  }
});

it.each([1, 2])('accepts a %i pixel bar only when the embedded edges are black', async (width) => {
  const doc = await PDFDocument.create();
  doc.addPage([60, 60]);
  const source = await doc.save();
  const photo = await picture(source);
  const rect = { x: 10, y: 20, width, height: 10 };
  const options = {
    dpi: 72,
    reOcr: false,
    verifyStrings: [],
    boxes: [{ id: 'mark', page: 1, rect }],
  };
  const rasterize = async () => ({ ...photo, png: encodeRgbPng(toOpaqueRgb(photo)) });
  const apply = () => applyRedactions(source, options, { rasterize, render: nodeRenderPort });
  const { result } = await apply();
  const samples = await savedSamples(result.bytes);
  for (let y = 30; y < 40; y++) {
    const offset = 3 * (y * 60 + 10);
    expect(samples.subarray(offset, offset + 3 * width).every((byte) => byte === 0)).toBe(true);
  }
  const correct = burn.burnRects;
  const spy = vi.spyOn(burn, 'burnRects').mockImplementation((png, rects) =>
    correct(
      png,
      rects.map((r) => ({ ...r, y: r.y + 1 }))
    )
  );
  try {
    await expect(apply()).rejects.toThrow(/NOT applied.*page 1/);
  } finally {
    spy.mockRestore();
  }
});
