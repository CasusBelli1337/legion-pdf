/**
 * Red team round 4, R4-C1: the carried-over form copied its default resources
 * (/DR) whole, so a picture listed there that only the removed page's field
 * drew stayed in the file after Delete, Extract, Split, Insert and Redact.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDict, PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fakePageRaster } from '../redact/raster.testkit';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { fillFormFields } from './fill-form';
import { sealResult } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import { trimFormResources, unusedFormResources } from './form-resources';

const STAMP = 'ZQXPAGETWOSTAMPASHFORD';

/** Page 1 holds field "name"; page 2 holds field "ssn" whose appearance stamps a picture also in /DR. */
async function formWithStampInDefaults(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const { context } = document;
  const font = (await document.embedFont(StandardFonts.Helvetica)).ref;
  const stamp = context.register(
    context.stream(STAMP, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: STAMP.length,
      Height: 1,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
  const [one, two] = [document.addPage([300, 300]), document.addPage([300, 300])];
  const appearance = context.register(
    context.stream('/Tx BMC BT /Helv 10 Tf 2 6 Td (Perrin Vale) Tj ET EMC /Stamp Do', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 200, 20],
      Resources: { Font: { Helv: font }, XObject: { Stamp: stamp } },
    })
  );
  const widget = (page: typeof one, name: string, extra: Record<string, unknown>) =>
    context.register(
      context.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        FT: 'Tx',
        T: PDFString.of(name),
        Rect: [20, 100, 220, 120],
        P: page.ref,
        F: 4,
        ...extra,
      })
    );
  const name = widget(one, 'name', { V: PDFString.of('Dana Ashford') });
  const ssn = widget(two, 'ssn', { AP: { N: appearance } });
  one.node.set(PDFName.of('Annots'), context.obj([name]));
  two.node.set(PDFName.of('Annots'), context.obj([ssn]));
  const form = context.obj({
    Fields: [name, ssn],
    DA: PDFString.of('/Helv 10 Tf 0 g'),
    DR: { Font: { Helv: font }, XObject: { Stamp: stamp } },
  });
  document.catalog.set(PDFName.of('AcroForm'), context.register(form));
  return document.save();
}

async function redactPageTwo(bytes: Uint8Array): Promise<Uint8Array> {
  const outcome = await applyRedactions(
    bytes,
    {
      boxes: [{ id: 'm', page: 2, rect: { x: 0, y: 0, width: 200, height: 200 } }],
      dpi: 72,
      reOcr: false,
      verifyStrings: [],
    },
    {
      render: nodeRenderPort,
      rasterize: () =>
        Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 72 })),
    }
  );
  return outcome.result.bytes;
}

describe('the form’s default resources after page operations', () => {
  it('the fixture holds the picture in /DR (control)', async () => {
    const source = await formWithStampInDefaults();
    expect(forensicHits(source, STAMP)).toBeGreaterThan(0);
  });

  it('Delete, Extract and Redact drop the picture only the removed page’s field drew', async () => {
    const source = await formWithStampInDefaults();
    const outputs = [
      (await deletePages(source, { pages: [2] })).bytes,
      (await extractPages(source, { pages: [1], removeFromSource: false })).bytes,
      await redactPageTwo(source),
    ];
    for (const bytes of outputs) expect(forensicHits(bytes, STAMP)).toBe(0);
  });

  it('keeps the font the kept field names, so the form can still be filled', async () => {
    const { bytes } = await deletePages(await formWithStampInDefaults(), { pages: [2] });
    const form = (await PDFDocument.load(bytes)).catalog.lookup(PDFName.of('AcroForm'), PDFDict);
    const fonts = form.lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
    expect(fonts.has(PDFName.of('Helv'))).toBe(true);
    const filled = await fillFormFields(bytes, {
      values: [{ name: 'name', value: 'Avery Lindqvist' }],
    });
    expect(filled.pagesOut).toBe(1);
  });

  it('the write guard refuses a /DR entry nothing names, and the trim clears it', async () => {
    const document = await PDFDocument.load(await formWithStampInDefaults());
    document.removePage(1);
    expect(unusedFormResources(document)).toBeGreaterThan(0);
    await expect(sealResult(await document.save(), 1, 1, undefined)).rejects.toThrow(
      /default list holds pictures or fonts no field uses/
    );
    expect(trimFormResources(document)).toBeGreaterThan(0);
    expect(unusedFormResources(document)).toBe(0);
  });
});
