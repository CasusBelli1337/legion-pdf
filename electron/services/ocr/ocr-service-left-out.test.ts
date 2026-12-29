/**
 * Text recognition over a document with a page too large to draw: that page is
 * never asked for (a raster of it would fail the whole run), every other page
 * is recognized, and the receipt names the page left out.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { inkedPng } from '@core/ocr/png-fixture.testkit';
import { OcrService } from './ocr-service';

const WIDTH = 255;
const HEIGHT = 330;
const HOCR = `<div class='ocr_page' title='bbox 0 0 ${WIDTH} ${HEIGHT}'>
  <span class='ocr_line' title='bbox 20 30 400 45'>
    <span class='ocrx_word' title='bbox 20 30 120 45; x_wconf 93'>EXHIBIT</span>
  </span>
</div>`;

let roots: string[] = [];

afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
  roots = [];
});

async function threePages(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let index = 0; index < 3; index += 1) document.addPage([612, 792]);
  return document.save();
}

async function serviceRefusing(tooLarge: readonly number[]) {
  const tempRoot = await mkdtemp(join(tmpdir(), 'librarius-ocr-left-out-'));
  roots.push(tempRoot);
  const requestRaster = vi.fn(async (request: { page: number }) => {
    if (tooLarge.includes(request.page)) throw new Error(`Page ${request.page} was not drawn.`);
    return { requestId: 'r', png: inkedPng(WIDTH, HEIGHT), widthPx: WIDTH, heightPx: HEIGHT };
  });
  const service = new OcrService({
    requestRaster,
    emitProgress: () => undefined,
    locate: () => ({ command: '/fake/tesseract', source: 'bundled', tessdataPrefix: null }),
    measureMachine: async () => ({ cores: 2, freeMemBytes: 64 * 1024 ** 3, idleFraction: 1 }),
    tempRoot,
    runHocr: async () => HOCR,
    pagesTooLargeToDraw: (docId) => (docId === 'doc-1' ? tooLarge : []),
  });
  return { service, requestRaster };
}

const ALL = { pages: [1, 2, 3], language: 'eng', dpi: 300 };

describe('OcrService.run with a page too large to draw', () => {
  it('recognizes every other page and names the one left out', async () => {
    const { service, requestRaster } = await serviceRefusing([2]);
    const result = await service.run('doc-1', await threePages(), ALL);

    expect(result.detail.pagesOcred).toEqual([1, 3]);
    expect(result.detail.pagesLeftOut).toEqual([2]);
    expect(requestRaster.mock.calls.map(([request]) => request.page).sort()).toEqual([1, 3]);
    expect(result.pagesOut).toBe(3);
  });

  it('says nothing was left out of an ordinary run', async () => {
    const { service } = await serviceRefusing([]);
    const result = await service.run('doc-1', await threePages(), ALL);
    expect(result.detail.pagesLeftOut).toBeUndefined();
  });

  it('gives the reason, not an empty run, when every page asked for is too large', async () => {
    const { service, requestRaster } = await serviceRefusing([2]);
    await expect(service.run('doc-1', await threePages(), { ...ALL, pages: [2] })).rejects.toThrow(
      'Page 2 was left out: a part of it unpacks to more than 256 MB.'
    );
    expect(requestRaster).not.toHaveBeenCalled();
  });
});

it('asks for the starting revision on every picture, including after filtering pages', async () => {
  const { service, requestRaster } = await serviceRefusing([2]);
  await service.run('doc-1', await threePages(), { ...ALL, revision: 7 });
  expect(requestRaster).toHaveBeenCalledTimes(2);
  for (const [request] of requestRaster.mock.calls) expect(request).toMatchObject({ revision: 7 });
});
