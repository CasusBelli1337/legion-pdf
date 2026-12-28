/**
 * The picture of a page that goes to text recognition, a redaction or an
 * export must not depend on the monitor. Drawn here by the real pdf.js.
 */

import { createHash } from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_SCALE, answerPixelRatioOf } from './fixed-scale';
import { openBytes, pdfjs } from './layout/node-pipeline.testkit';

const SIDE = 40;
/** The picture is 40 pixels across an inch, so 100 DPI enlarges it two and a half times. */
const DPI = 100;

interface DrawablePage {
  getViewport(parameters: { scale: number }): { width: number; height: number };
  render(parameters: object): { promise: Promise<void> };
}

async function scan(): Promise<Uint8Array> {
  const picture = createCanvas(SIDE, SIDE);
  const context = picture.getContext('2d');
  for (let at = 0; at < SIDE * SIDE; at += 1) {
    const grey = (at * 7919) % 256;
    context.fillStyle = `rgb(${grey},${grey},${grey})`;
    context.fillRect(at % SIDE, Math.floor(at / SIDE), 1, 1);
  }
  const document = await PDFDocument.create();
  const image = await document.embedPng(picture.toBuffer('image/png'));
  document.addPage([72, 72]).drawImage(image, { x: 0, y: 0, width: 72, height: 72 });
  return document.save();
}

let bytes: Uint8Array;
beforeAll(async () => {
  const { OutputScale } = (await pdfjs()) as unknown as {
    OutputScale: { readonly pixelRatio: number };
  };
  answerPixelRatioOf(OutputScale);
  bytes = await scan();
});
afterEach(() => vi.unstubAllGlobals());

async function hashAt(displayScale: number, extra: object): Promise<string> {
  vi.stubGlobal('devicePixelRatio', displayScale);
  const page = (await (await openBytes(bytes)).getPage(1)) as DrawablePage;
  const viewport = page.getViewport({ scale: DPI / 72 });
  const canvas = createCanvas(viewport.width, viewport.height);
  await page.render({ canvas: null, canvasContext: canvas.getContext('2d'), viewport, ...extra })
    .promise;
  return createHash('sha256').update(canvas.data()).digest('hex');
}

describe('a page picture at 100%, 125% and 250% display scaling', () => {
  it('is the same picture', async () => {
    const hashes = [await hashAt(1, FIXED_SCALE)];
    for (const scale of [1.25, 2.5]) hashes.push(await hashAt(scale, FIXED_SCALE));
    expect(new Set(hashes).size).toBe(1);
  });

  it('would not be without FIXED_SCALE, and the screen keeps its own answer', async () => {
    await hashAt(2.5, FIXED_SCALE);
    expect(await hashAt(2.5, {})).not.toBe(await hashAt(1, {}));
  });
});
