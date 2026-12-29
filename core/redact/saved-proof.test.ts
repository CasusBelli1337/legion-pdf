import { rgb } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import { pixelsOf, type PagePicture } from '../ops/scrub-render-pixels';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { picture, sheetBytes, sheets, type Sheet } from '../ops/visible-frame.testkit';
import { applyRedactions } from './apply';
import * as burn from './burn';
import { displaySize } from '@core/ocr';
import { pdfRectToPixels } from './geometry';
import { toOpaqueRgb } from './png-decode';
import { encodeRgbPng } from './png-encode';

const rect = { x: 35, y: 310, width: 160, height: 35 };
const options = {
  dpi: 72,
  reOcr: false,
  verifyStrings: [],
  boxes: [
    {
      id: 'mark',
      page: 1,
      rect,
      sourceMatch: { page: 1, text: 'Dune record', index: 0, quads: [rect] },
    },
  ],
};

async function printed(spec: Sheet) {
  return sheetBytes(spec, (p) =>
    p.drawText('Dune record', { x: 42, y: 320, size: 14, color: rgb(0, 0, 0.7) })
  );
}

function rasterize(source: PagePicture) {
  const { widthPx, heightPx } = source;
  return async () => ({ ...source, png: encodeRgbPng(toOpaqueRgb(source)), widthPx, heightPx });
}

/** Find the letters directly in the original drawing, without consulting either mapper. */
function checkInk(before: PagePicture, after: PagePicture) {
  expect([after.widthPx, after.heightPx]).toEqual([before.widthPx, before.heightPx]);
  let letters = 0,
    remaining = 0,
    black = 0;
  for (let i = 0; i < before.samples.length; i += 4) {
    const dark = after.samples[i] === 0 && after.samples[i + 1] === 0 && after.samples[i + 2] === 0;
    if (dark) black++;
    if (before.samples[i] === 255) continue;
    letters++;
    if (!dark) remaining++;
  }
  expect(letters).toBeGreaterThan(100);
  expect(remaining).toBe(0);
  expect(black).toBeGreaterThan(letters);
  expect(black).toBeLessThan((after.widthPx * after.heightPx) / 5);
}

it.each(sheets)('destroys the letters in the saved pixels – $name', async (spec) => {
  const dpi = spec.name === 'same proportions' ? 300 : 72;
  const bytes = await printed(spec);
  const source = await picture(bytes, dpi);
  const { result, burned } = await applyRedactions(
    bytes,
    { ...options, dpi },
    { rasterize: rasterize(source), render: nodeRenderPort }
  );
  expect(result.detail.verified).toBe(true);
  if (dpi === 300) expect(burned[0]?.bars[0]).toMatchObject({ x: 145, y: 854 });
  checkInk(source, await picture(result.bytes, dpi));
});

it('refuses a real burn shifted away from the word even though the text is gone', async () => {
  const bytes = await printed({ name: 'misplaced' });
  const original = bytes.slice();
  const correct = burn.burnRects;
  const wrong = vi.spyOn(burn, 'burnRects').mockImplementation((png, rects) =>
    correct(
      png,
      rects.map((r) => ({ ...r, y: r.y + 60 }))
    )
  );
  try {
    const raster = await picture(bytes);
    await expect(
      applyRedactions(bytes, options, { render: nodeRenderPort, rasterize: rasterize(raster) })
    ).rejects.toThrow(/NOT applied.*page 1.*original document was not changed/);
    expect(wrong).toHaveBeenCalledOnce();
    expect(bytes).toEqual(original);
  } finally {
    wrong.mockRestore();
  }
});

it.each(['white pixel', 'failed draw', 'short draw'])(
  'refuses a %s and always closes the drawing',
  async (fault) => {
    const bytes = await printed({ name: fault });
    const close = vi.fn();
    const render = {
      open: async (saved: Uint8Array) => ({
        close,
        picture: async () => {
          if (fault === 'failed draw') throw new Error('unavailable');
          const drawn = await picture(saved);
          drawn.samples[4 * (220 * drawn.widthPx + 60)] = 1;
          if (fault === 'short draw') drawn.samples = drawn.samples.slice(4);
          return drawn;
        },
      }),
    };
    await expect(
      applyRedactions(bytes, options, { render, rasterize: rasterize(await picture(bytes)) })
    ).rejects.toThrow(/NOT applied.*page 1/);
    expect(close).toHaveBeenCalledOnce();
  }
);

it('refuses disjoint boxes before attempting any photograph', async () => {
  const bytes = await printed({ name: 'disjoint', crop: [400, 20, 550, 200] });
  const rasterize = vi.fn();
  await expect(
    applyRedactions(bytes, options, { render: nodeRenderPort, rasterize })
  ).rejects.toThrow(/^Page 1 has no usable visible area/);
  expect(rasterize).not.toHaveBeenCalled();
});

it('refuses a mark with no position before burning another mark', async () => {
  const bytes = await printed({ name: 'missing coordinate' });
  const boxes = [...options.boxes, { id: 'bad', page: 1, rect: { ...rect, x: NaN } }];
  const rasterize = vi.fn();
  await expect(
    applyRedactions(bytes, { ...options, boxes }, { render: nodeRenderPort, rasterize })
  ).rejects.toThrow(/could not be placed/);
  expect(rasterize).not.toHaveBeenCalled();
});

/** The burn and the proof reach an edge by different sums, which can land either side of a pixel. */
it.each([0, 90, 180, 270])(
  'the proof asks for no pixel the burn left out, turned %i',
  (rotation) => {
    const crop = { x: 0, y: 0, width: 612, height: 792 };
    const { width, height } = displaySize(rotation, crop);
    const scale = 300 / 72;
    const [widthPx, heightPx] = [Math.ceil(width * scale), Math.ceil(height * scale)];
    let checked = 0;
    for (let x = 0; x < 400; x += 0.6)
      for (let y = 0; y < 700; y += 13.2) {
        const mark = { x, y, width: 612 * 0.32, height: 792 * 0.06 };
        const burned = pdfRectToPixels(mark, rotation, crop, widthPx, heightPx, scale);
        const asked = pixelsOf({ crop, rotation, widthPx, heightPx, scale }, mark);
        if (asked === null) throw new Error('The mark is on the page.');
        expect(asked.left).toBeGreaterThanOrEqual(burned.x);
        expect(asked.top).toBeGreaterThanOrEqual(burned.y);
        expect(asked.right).toBeLessThanOrEqual(burned.x + burned.width);
        expect(asked.bottom).toBeLessThanOrEqual(burned.y + burned.height);
        checked++;
      }
    expect(checked).toBeGreaterThan(30_000);
  }
);
