import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import { nodeRenderPort } from '../ops/scrub-render.testkit';
import { applyRedactions } from './apply';

const TERM = 'Quillfeather';

/** The term once in view and once above the crop line. */
async function cropped() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  const width = font.widthOfTextAtSize(TERM, 14);
  const boxes = [400, 750].map((y, index) => {
    page.drawText(TERM, { x: 200, y, size: 14, font });
    const quad = { x: 200, y: y - 4, width, height: 16 };
    const rect = { x: 197, y: y - 6, width: width + 6, height: 20 };
    return {
      id: `m${index}`,
      page: 1,
      rect,
      sourceMatch: { page: 1, text: TERM, index, quads: [quad] },
    };
  });
  page.setCropBox(0, 0, 612, 720);
  return { bytes: await doc.save(), boxes };
}

it('refuses the whole run for a hit in the cropped-away part, and says what to do', async () => {
  const { bytes, boxes } = await cropped();
  const rasterize = vi.fn();
  const run = applyRedactions(
    bytes,
    { dpi: 72, reOcr: false, verifyStrings: [TERM], boxes },
    { rasterize, render: nodeRenderPort }
  );
  await expect(run).rejects.toThrow(
    /NOT applied: 1 mark \(for "Quillfeather"\) on page 1 is on text outside the visible page.*Remove hidden information/
  );
  expect(rasterize).not.toHaveBeenCalled();
});
