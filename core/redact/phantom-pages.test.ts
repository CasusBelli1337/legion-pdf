/**
 * A page that was destroyed must not come back as a stowaway. A link on a
 * surviving page that points at a redacted page (a deposition index, a table of
 * contents) used to drag the ORIGINAL page — text and all — into the output,
 * because pdf-lib's copier follows the link's page reference and copies
 * whatever it finds there.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { deletePages } from '@core/ops';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from '@core/ops/scrub-forensics.testkit';
import { fakePageRaster } from './raster.testkit';

const SECRET = 'SECRETONPAGETWO';

/** Page 1 is an index whose link points at page 2; page 2 holds the secret. */
async function indexedDocument(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const index = document.addPage([300, 300]);
  index.drawText('Index', { x: 20, y: 250, size: 12, font });
  const target = document.addPage([300, 300]);
  target.drawText(SECRET, { x: 20, y: 200, size: 12, font });
  const link = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [20, 240, 120, 260],
      Dest: [target.ref, PDFName.of('Fit')],
    })
  );
  index.node.addAnnot(link);
  return document.save();
}

async function redactPageTwo(bytes: Uint8Array): Promise<Uint8Array> {
  const outcome = await applyRedactions(
    bytes,
    {
      boxes: [{ id: 'm', page: 2, rect: { x: 10, y: 180, width: 280, height: 50 } }],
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

describe('pages that were destroyed stay destroyed', () => {
  it('a link to a redacted page does not carry the original page into the file', async () => {
    const source = await indexedDocument();
    expect(forensicHits(source, SECRET)).toBeGreaterThan(0);

    const output = await redactPageTwo(source);

    expect(forensicHits(output, SECRET)).toBe(0);
    expect(await fileStructure(output)).toEqual(CLEAN_STRUCTURE);
  });

  it('the link now points at the rebuilt page, not at a hidden copy', async () => {
    const output = await PDFDocument.load(await redactPageTwo(await indexedDocument()));
    const [index, target] = output.getPages();
    const link = index?.node.Annots()?.lookup(0);
    const dest = link?.toString() ?? '';
    expect(target).toBeDefined();
    expect(dest).toContain(target?.ref.toString() ?? 'missing');
  });

  it('a link to a deleted page does not carry the deleted page into the file', async () => {
    const result = await deletePages(await indexedDocument(), { pages: [2] });
    expect(forensicHits(result.bytes, SECRET)).toBe(0);
    expect(await fileStructure(result.bytes)).toEqual(CLEAN_STRUCTURE);
  });
});
