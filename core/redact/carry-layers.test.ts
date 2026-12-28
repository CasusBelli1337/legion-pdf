// Release proof, finding F1: a redaction copied the kept pages without the document's layer
// list, so a layer that was switched OFF showed on a page that was never redacted – in the
// app, in print and in every other reader.
import { describe, expect, it } from 'vitest';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';
import { hiddenLayers } from '@core/ops/scrub-layers';
import { loadPdf } from '@core/ops';
import { rebuildWithImagePages } from './image-pages';
import { fakePageRaster } from './raster.testkit';
import type { BurnedRaster } from './image-pages';

const SECRET = 'SSN 545-45-6789';
const HIDDEN = 'ZQX-OFF-LAYER privileged draft note';

/** Page 1 carries the term; page 2 carries text on a layer that is switched OFF. */
async function source(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([200, 300]).drawText(SECRET, { x: 10, y: 250, size: 10, font });
  const page = pdf.addPage([200, 300]);
  page.drawText('Visible cover memo', { x: 10, y: 250, size: 10, font });
  const layer = pdf.context.register(
    pdf.context.obj({ Type: 'OCG', Name: PDFString.of('Draft notes') })
  );
  pdf.catalog.set(
    PDFName.of('OCProperties'),
    pdf.context.obj({ OCGs: [layer], D: { Order: [layer], OFF: [layer] } })
  );
  page.node.Resources()?.set(PDFName.of('Properties'), pdf.context.obj({ LOff: layer }));
  page.pushOperators(PDFOperator.of('BDC' as never, [PDFName.of('OC'), PDFName.of('LOff')]));
  page.drawText(HIDDEN, { x: 10, y: 200, size: 8, font });
  page.pushOperators(PDFOperator.of('EMC' as never));
  return pdf.save({ useObjectStreams: false });
}

function rasterFor(page: number): BurnedRaster {
  const raster = fakePageRaster({
    crop: { x: 0, y: 0, width: 200, height: 300 },
    dpi: 72,
  });
  return {
    page,
    png: raster.png,
    widthPx: raster.widthPx,
    heightPx: raster.heightPx,
  };
}

/** Page 2's drawing instructions, decoded. */
function pageTwoContent(pdf: PDFDocument): string {
  const contents = pdf.getPage(1).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
  return streams
    .map((entry) => pdf.context.lookup(entry))
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1'))
    .join('\n');
}

/**
 * What a reader does with the layer's text on page 2: 'hidden' while the page
 * still draws it inside a layer the document declares OFF, 'removed' when the
 * page no longer draws it, 'SHOWN' when it is drawn and nothing switches it off.
 */
async function layerTextIs(bytes: Uint8Array): Promise<'hidden' | 'removed' | 'SHOWN'> {
  const pdf = await PDFDocument.load(bytes);
  if (!/\/OC\s*\/LOff\s+BDC/.test(pageTwoContent(pdf))) return 'removed';
  const properties = pdf.catalog.lookup(PDFName.of('OCProperties'));
  return properties !== undefined && properties.toString().includes('/OFF') ? 'hidden' : 'SHOWN';
}

describe('redaction and switched-off layers on the pages it keeps', () => {
  it('does not make a switched-off layer visible on a page that was not redacted', async () => {
    const before = await source();
    expect(await layerTextIs(before)).toBe('hidden');
    const after = await rebuildWithImagePages(before, [rasterFor(1)], {
      needles: [SECRET],
      marksByPage: new Map(),
      keepQuotingComments: false,
    });
    expect(await layerTextIs(after.bytes)).toBe('hidden');
    // The kept page's mark names the very group the carried list switches off.
    expect(hiddenLayers(await loadPdf(after.bytes))).toMatchObject({ count: 1, pages: [2] });
    expect(after.carryOver.notCarried).not.toContain('Layers');
  });
});
