/** Differing reader and writer interpretations must stop before an image can be certified. */
import { PDFDocument, PDFName, PDFNumber, degrees } from 'pdf-lib';
import { it, expect, vi } from 'vitest';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { picture, sheetBytes } from '../ops/visible-frame.testkit';
import * as burn from './burn';
import { applyRedactions } from './apply';
import { encodeRgbPng } from './png-encode';
import { toOpaqueRgb } from './png-decode';
import { agrees, frameOf } from './reader-frame';
import { proveSavedBars } from './saved-proof';
import { planRedactions } from './plan';

const rect = { x: 30, y: 90, width: 70, height: 12 };
const options = {
  dpi: 72,
  reOcr: false,
  verifyStrings: [],
  boxes: [{ page: 1, rect, id: 'mark' }],
};

async function twoPages(key: string, page: number) {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  doc.addPage([200, 200]);
  const leaf = doc.getPage(page - 1);
  leaf.setRotation(degrees(180));
  if (!key.includes('Box')) leaf.setCropBox(0, 0, 150, 150);
  doc.catalog.Pages().set(PDFName.Rotate, PDFNumber.of(90));
  const raw = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
  const changed = raw.replace('/Rotate 180', key);
  expect(changed).not.toEqual(raw);
  return new Uint8Array(Buffer.from(changed, 'latin1'));
}

it.each([
  '/R#6ftate 180',
  '/Cr#6fpBox [0 0 140 140]',
  '/Rotate (180)',
  '/Rotate <313830>',
  '/Rotate [180]',
  '/Rotate null',
  '/UserUnit null',
  '/CropBox null',
  '/MediaBox null',
  '/Parent null',
])('refuses %s on a marked page', async (key) => {
  const bytes = await twoPages(key, 1);
  const rasterize = vi.fn();
  await expect(
    applyRedactions(bytes, options, { rasterize, render: nodeRenderPort })
  ).rejects.toThrow(/^Page 1 /);
  expect(rasterize).not.toHaveBeenCalled();
});

it.each([
  '/R#6Ftate 180',
  '/#52otate 180',
  '/Cr#6FpBox [0 0 140 140]',
  '/Medi#61Box [0 0 140 140]',
  '/Us#65rUnit 2',
])('reads %s as the renderer does', async (key) => {
  const bytes = await twoPages(key, 1);
  const frame = frameOf((await PDFDocument.load(bytes)).getPage(0));
  expect(agrees(frame, await picture(bytes), 72)).toBe(true);
});

it('refuses an escaped crop on a kept page before photographing another', async () => {
  const bytes = await twoPages('/Cr#6fpBox [0 0 100 140]', 2);
  const rasterize = vi.fn();
  await expect(
    applyRedactions(bytes, options, { rasterize, render: nodeRenderPort })
  ).rejects.toThrow(/^Page 2 /);
  expect(rasterize).not.toHaveBeenCalled();
});

it('checks a kept page again on saved bytes', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  const before = doc.getPages().map(frameOf);
  doc.getPage(1).setCropBox(0, 0, 100, 100);
  await expect(
    proveSavedBars(await doc.save(), planRedactions(options, 2), before, nodeRenderPort)
  ).rejects.toThrow(/Page 2/);
});

async function wrongCounts() {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const pages = Array.from({ length: 5 }, () => doc.addPage([200, 200]));
  const root = doc.catalog.Pages();
  function branch(start: number, end: number, Count: number) {
    const leaves = pages.slice(start, end);
    const ref = context.register(
      context.obj({
        Type: 'Pages',
        Parent: context.getObjectRef(root),
        Count,
        Kids: leaves.map((p) => p.ref),
      })
    );
    for (const leaf of leaves) leaf.node.setParent(ref);
    return ref;
  }
  root.set(PDFName.of('Kids'), context.obj([branch(0, 2, 1), branch(2, 4, 3), branch(4, 5, 1)]));
  return doc.save();
}

it('refuses when page two of five in the viewer is the writer’s third leaf', async () => {
  const bytes = await wrongCounts();
  const doc = await PDFDocument.load(bytes);
  const photo = await picture(bytes, 72, 2);
  expect(doc.getPageCount()).toBe(5);
  expect(photo.frame?.ref?.num).toBe(doc.getPage(2).ref.objectNumber);
  const rasterize = async (page: number) => {
    const shot = await picture(bytes, 72, page);
    return { ...shot, png: encodeRgbPng(toOpaqueRgb(shot)) };
  };
  const boxes = [...options.boxes, { page: 2, rect, id: 'second' }];
  const spy = vi.spyOn(burn, 'burnRects');
  try {
    await expect(
      applyRedactions(bytes, { ...options, boxes }, { rasterize, render: nodeRenderPort })
    ).rejects.toThrow(/page 2/);
    expect(spy).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});

it.each(['ref', 'view', 'rotate', 'userUnit', 'viewport', 'missing'])(
  'refuses a mismatched %s on either draw',
  async (fault) => {
    const bytes = await sheetBytes({ name: 'page' });
    const photo = await picture(bytes);
    function damaged(source: typeof photo) {
      const frame = structuredClone(source.frame);
      if (!frame) throw new Error('Missing frame');
      if (fault === 'ref') frame.ref = { num: 99, gen: 0 };
      if (fault === 'view') frame.view[0] = 0.002;
      if (fault === 'rotate') frame.rotate = 180;
      if (fault === 'userUnit') frame.userUnit = 2;
      if (fault === 'viewport') frame.viewport.width -= 0.01;
      const { frame: _original, ...rest } = source;
      return fault === 'missing' ? rest : { ...rest, frame };
    }
    const png = encodeRgbPng(toOpaqueRgb(photo));
    const rasterize = async () => ({ ...damaged(photo), png });
    await expect(
      applyRedactions(bytes, options, { rasterize, render: nodeRenderPort })
    ).rejects.toThrow(/page 1/);
    const render = {
      open: async (saved: Uint8Array) => ({
        picture: async () => damaged(await picture(saved)),
        close: async () => undefined,
      }),
    };
    await expect(
      applyRedactions(bytes, options, { rasterize: async () => ({ ...photo, png }), render })
    ).rejects.toThrow(/page 1/);
  }
);
