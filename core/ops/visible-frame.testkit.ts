/** One fictional sheet. Every variation keeps the same words inside the window. */
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PagePicture } from './scrub-render-pixels';
import { PDFDocument, PDFName, PDFNumber, type PDFPage } from 'pdf-lib';
import { nodeRenderPort } from './scrub-render.testkit';

export interface Sheet {
  name: string;
  media?: number[];
  crop?: number[];
  rotation?: number;
  unit?: number;
}

export const inside = [20, 40, 280, 450];
export const sheets: Sheet[] = [
  { name: 'same proportions', crop: [0, 0, 480, 825] },
  { name: 'left', crop: [-90, 40, 280, 450] },
  { name: 'right', crop: [20, 40, 590, 450] },
  { name: 'top', crop: [20, 40, 280, 800] },
  { name: 'bottom', crop: [20, -50, 280, 450] },
  { name: 'all edges', crop: [-40, -100, 450, 660] },
  { name: 'negative origin', media: [-60, -40, 320, 550], crop: [-50, -20, 300, 460] },
  { name: 'inside', crop: inside },
  { name: 'quarter', crop: inside, rotation: 90 },
  { name: 'half', crop: inside, rotation: 180 },
  { name: 'three quarters', crop: inside, rotation: 270 },
  { name: 'invalid turn', crop: inside, rotation: 170 },
  { name: 'double size', crop: inside, unit: 2 },
  { name: 'reversed', media: [320, 550, 0, 0], crop: [280, 450, 20, 40] },
  { name: 'absent' },
];

export async function sheetBytes(
  spec: Sheet,
  paint?: (page: PDFPage) => void
): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const page = document.addPage([320, 550]);
  const set = (key: string, value: number | number[]) =>
    page.node.set(
      PDFName.of(key),
      typeof value === 'number' ? PDFNumber.of(value) : document.context.obj(value)
    );
  if (spec.media) set('MediaBox', spec.media);
  if (spec.crop) set('CropBox', spec.crop);
  if (spec.rotation) set('Rotate', spec.rotation);
  if (spec.unit) set('UserUnit', spec.unit);
  paint?.(page);
  return document.save();
}

export async function picture(bytes: Uint8Array, dpi = 72, page = 1) {
  const file = await nodeRenderPort.open(bytes);
  try {
    return await file.picture(page, dpi, 'all');
  } finally {
    await file.close();
  }
}

export async function viewportOf(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    return page.getViewport({ scale: 1 });
  } finally {
    await task.destroy();
  }
}

/** The bounding box of actual ink in a pdf.js drawing, in screen pixels. */
export function inkBounds({ samples, widthPx, heightPx, channels }: PagePicture) {
  let left = widthPx,
    top = heightPx,
    right = 0,
    bottom = 0;
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      const i = (y * widthPx + x) * channels;
      if (samples[i] === 255 && samples[i + 1] === 255 && samples[i + 2] === 255) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (left >= right || top >= bottom) throw new Error('Nothing was drawn.');
  return { left, top, right, bottom };
}

export function screenBox(
  view: Awaited<ReturnType<typeof viewportOf>>,
  rect: { x: number; y: number; width: number; height: number }
) {
  const { x, y, width, height } = rect;
  const [a, b] = view.convertToViewportPoint(x, y) as [number, number];
  const [c, d] = view.convertToViewportPoint(x + width, y + height) as [number, number];
  return {
    left: Math.min(a, c),
    right: Math.max(a, c),
    top: Math.min(b, d),
    bottom: Math.max(b, d),
  };
}
