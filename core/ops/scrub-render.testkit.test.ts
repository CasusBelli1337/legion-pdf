/**
 * The Node drawing port reads a page's pixels from the canvas's own buffer, not
 * through getImageData (scrub-render.testkit.ts says why). The render tests
 * compare those pixels, so the fast read must hand back the very bytes the
 * exact one does: on a page pdf.js drew, and on a picture with see-through
 * pixels, where it must take the exact way.
 */

import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { samplesOf } from './scrub-render.testkit';

/** Colour, text and a half see-through box over another: blending a premultiplied read would get wrong. */
async function colourfulPage(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([300, 200]);
  page.drawText('ZQXKEPTPERRINVALE', { x: 20, y: 150, size: 14, font, color: rgb(0.8, 0.1, 0.2) });
  page.drawRectangle({ x: 40, y: 40, width: 120, height: 60, color: rgb(0.1, 0.6, 0.9) });
  page.drawRectangle({
    x: 100,
    y: 70,
    width: 120,
    height: 60,
    color: rgb(1, 0.8, 0),
    opacity: 0.4,
  });
  return document.save();
}

describe('the Node drawing port reads pixels', () => {
  it('as the same straight RGBA bytes getImageData gives, for a page pdf.js drew', async () => {
    const loaded = await getDocument({ data: await colourfulPage(), verbosity: 0 }).promise;
    try {
      const page = await loaded.getPage(1);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      await page.render({
        canvas: null,
        canvasContext: context as never,
        viewport,
        annotationMode: AnnotationMode.DISABLE,
      }).promise;
      const fast = samplesOf(canvas, context, canvas.width, canvas.height);
      const exact = context.getImageData(0, 0, canvas.width, canvas.height).data;
      expect(fast.length).toBe(canvas.width * canvas.height * 4);
      expect(Buffer.from(fast).equals(Buffer.from(exact))).toBe(true);
      // It took the fast way: the page is opaque, as pdf.js paints it on white.
      expect(fast.some((value, index) => index % 4 === 3 && value !== 255)).toBe(false);
    } finally {
      await loaded.loadingTask.destroy();
    }
  });

  it('the exact way when a pixel is see-through, so nothing is read premultiplied', () => {
    const canvas = createCanvas(4, 2);
    const context = canvas.getContext('2d');
    context.fillStyle = 'rgba(200, 100, 50, 0.5)';
    context.fillRect(0, 0, 4, 2);
    const samples = samplesOf(canvas, context, 4, 2);
    const exact = context.getImageData(0, 0, 4, 2).data;
    expect(Buffer.from(samples).equals(Buffer.from(exact))).toBe(true);
    // Straight, not premultiplied: the red channel stays near 200, not near 100.
    expect(samples[0]).toBeGreaterThan(190);
  });
});
