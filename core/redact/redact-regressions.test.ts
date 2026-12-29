/**
 * Redaction recoveries an adversarial review made, kept closed: a term left in
 * a form field on another page, and a drawn-box redaction that could not be
 * kept searchable.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { RedactApplyOptions } from '@shared/types';
import { fakePageRaster } from './raster.testkit';
import { RedactionNotVerifiedError } from './types';
import { verifyRedaction } from './verify';

const TERM = 'MARKERECHOQ5 Ashford';

const ports = {
  render: nodeRenderPort,
  rasterize: () =>
    Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 72 })),
};

async function termOnPageOneAndInAFieldOnPageTwo(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([300, 300]).drawText(TERM, { x: 40, y: 190, size: 12, font });
  const second = document.addPage([300, 300]);
  const field = document.getForm().createTextField('client');
  field.setText(TERM);
  field.addToPage(second, { x: 20, y: 100, width: 250, height: 20 });
  return document.save();
}

function searchMark(): RedactApplyOptions {
  return {
    boxes: [
      {
        id: 'm',
        page: 1,
        rect: { x: 30, y: 180, width: 240, height: 30 },
        sourceMatch: { page: 1, text: TERM, index: 0, quads: [] },
      },
    ],
    dpi: 72,
    reOcr: false,
    verifyStrings: [TERM],
  };
}

describe('redaction recoveries stay closed', () => {
  it('refuses, and says to mark it, when the term is still in a form field elsewhere', async () => {
    const source = await termOnPageOneAndInAFieldOnPageTwo();
    const attempt = applyRedactions(source, searchMark(), ports);
    await expect(attempt).rejects.toThrow(RedactionNotVerifiedError);
    await expect(applyRedactions(source, searchMark(), ports)).rejects.toThrow(
      /form field.*Draw a box over each form field that shows the term/
    );
  });

  it('proves a drawn-box redaction again after its text layer is written back', async () => {
    const source = await termOnPageOneAndInAFieldOnPageTwo();
    const drawn = await applyRedactions(
      source,
      {
        boxes: [{ id: 'b', page: 2, rect: { x: 10, y: 90, width: 280, height: 40 } }],
        dpi: 72,
        reOcr: false,
        verifyStrings: [],
      },
      ports
    );
    const again = await verifyRedaction({
      bytes: drawn.result.bytes,
      targets: drawn.targets,
      pagesRebuilt: drawn.plan.pages,
      expectNoTextOnRebuiltPages: false,
      instancesDestroyed: drawn.plan.instanceCount,
      allowedCarriers: drawn.allowedCarriers,
    });
    expect(again.verified).toBe(true);
  });
});
