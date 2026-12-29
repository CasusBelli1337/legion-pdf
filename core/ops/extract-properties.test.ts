import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { expect, it } from 'vitest';
import { extractPages } from './extract';
import { forensicHits } from './scrub-forensics.testkit';
import { splitByRanges } from './split';

const words = (tagged: string, shown: string): string =>
  `${tagged} BDC BT /F1 12 Tf 72 700 Td (${shown}) Tj ET EMC`;

// Two pages with one resource list. Page 2's property list has the name of a tag page 1 uses.
it('leaves the text a page left out stood for behind, whatever its property list is called', async () => {
  const source = await PDFDocument.create();
  const font = await source.embedFont(StandardFonts.Helvetica);
  await source.flush();
  const { context } = source;
  const resources = context.register(
    context.obj({
      Font: { F1: font.ref },
      Properties: {
        Safe: { ActualText: context.obj('KEPTWORDS') },
        Span: { ActualText: context.obj('SECRETOTHERPAGE') },
      },
    })
  );
  for (const content of [words('/Span /Safe', 'Violet'), words('/Span /Span', 'Dune')]) {
    const page = source.addPage([612, 792]);
    page.node.set(PDFName.Resources, resources);
    page.node.set(PDFName.Contents, context.register(context.stream(content)));
  }
  const bytes = await source.save();
  const { bytes: one } = await extractPages(bytes, { pages: [1], removeFromSource: false });
  const [first, second] = (await splitByRanges(bytes, ['1', '2'])).detail.parts;
  for (const kept of [one, first ?? bytes]) {
    expect(forensicHits(kept, 'SECRETOTHERPAGE')).toBe(0);
    expect(forensicHits(kept, 'KEPTWORDS')).toBeGreaterThan(0);
  }
  expect(forensicHits(second ?? bytes, 'SECRETOTHERPAGE')).toBeGreaterThan(0);
});
