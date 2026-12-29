/**
 * Files an attorney really has, which the proofs of 0.10.2 refused at first:
 * found in the last review before release, 2026-12-28.
 */

import { PDFDocument, PDFName, PDFNull, PDFNumber } from 'pdf-lib';
import type { PDFDict } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { picture } from '../ops/visible-frame.testkit';
import type * as SizeLimits from '@shared/size-limits';
import { applyRedactions } from './apply';
import { toOpaqueRgb } from './png-decode';
import { encodeRgbPng } from './png-encode';

// A page picture of 60 by 60 points at 72 dpi is 10,800 bytes: over this ceiling, as a
// 30 by 42 inch sheet at 300 dpi is over the real one.
vi.mock('@shared/size-limits', async (original) => ({
  ...(await original<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 5_000,
}));

const options = {
  dpi: 72,
  reOcr: false,
  verifyStrings: [],
  boxes: [{ id: 'mark', page: 1, rect: { x: 10, y: 20, width: 20, height: 10 } }],
};

async function redact(bytes: Uint8Array) {
  const photo = await picture(bytes);
  const rasterize = async () => ({ ...photo, png: encodeRgbPng(toOpaqueRgb(photo)) });
  return applyRedactions(bytes, options, { rasterize, render: nodeRenderPort });
}

async function twoPages(oddly: (doc: PDFDocument, second: PDFDict) => void) {
  const doc = await PDFDocument.create();
  doc.addPage([60, 60]);
  doc.addPage([60, 60]);
  oddly(doc, doc.getPage(1).node);
  return doc.save();
}

it('a sheet whose picture is over the ceiling for unknown streams', async () => {
  const { result } = await redact(await twoPages(() => undefined));
  expect(result.detail.verified).toBe(true);
});

it.each<[string, (doc: PDFDocument, second: PDFDict) => void]>([
  ['a turn of null', (_doc, second) => second.set(PDFName.of('Rotate'), PDFNull)],
  ['a crop of null', (_doc, second) => second.set(PDFName.of('CropBox'), PDFNull)],
  [
    'a crop off the sheet',
    (doc, second) => second.set(PDFName.of('CropBox'), doc.context.obj([200, 200, 260, 260])),
  ],
  [
    'an empty crop',
    (doc, second) => second.set(PDFName.of('CropBox'), doc.context.obj([10, 10, 10, 10])),
  ],
  ['a page tree with a null parent', (doc) => doc.catalog.Pages().set(PDFName.Parent, PDFNull)],
])('%s on a page nobody marked does not stop the redaction', async (_name, oddly) => {
  const bytes = await twoPages(oddly);
  const { result } = await redact(bytes);
  expect(result.detail).toMatchObject({ verified: true, pagesRebuilt: [1] });
  expect(result.pagesOut).toBe(2);
});

it('what the caller changes last is what is proved and returned', async () => {
  const bytes = await twoPages(() => undefined);
  const photo = await picture(bytes);
  const rasterize = async () => ({ ...photo, png: encodeRgbPng(toOpaqueRgb(photo)) });
  const settle = async (made: Uint8Array) => {
    const doc = await PDFDocument.load(made);
    doc.catalog.set(PDFName.of('Settled'), PDFNumber.of(1));
    return doc.save();
  };
  const { result } = await applyRedactions(bytes, options, {
    rasterize,
    render: nodeRenderPort,
    settle,
  });
  const kept = await PDFDocument.load(result.bytes);
  expect(kept.catalog.get(PDFName.of('Settled'))?.toString()).toBe('1');
  const dropAll = async (made: Uint8Array) => {
    const doc = await PDFDocument.load(made);
    doc.getPage(0).node.delete(PDFName.of('Contents'));
    return doc.save();
  };
  await expect(
    applyRedactions(bytes, options, { rasterize, render: nodeRenderPort, settle: dropAll })
  ).rejects.toThrow(/NOT applied/);
});
