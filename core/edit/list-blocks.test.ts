import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import type { PageTextBlocks, PdfRect } from '@shared/types';
import { makeFormTextPdf, makeTextPdf, type TextPageSpec } from './edit-testkit';
import { inspectTextAt } from './inspect-text';
import { listTextBlocks } from './list-blocks';

/** Two paragraphs, a pleading line number in the margin, and a sideways slug. */
const PAGE: TextPageSpec = {
  width: 400,
  height: 400,
  lines: [
    { text: 'The parties agree that the closing date is', x: 60, y: 300 },
    { text: 'March 3, 2026 unless extended in', x: 60, y: 286 },
    { text: 'extraordinary circumstances.', x: 60, y: 272 },
    { text: 'UNRELATED PARAGRAPH BELOW', x: 60, y: 230 },
    { text: '1', x: 24, y: 300 },
    { text: 'Sideways margin slug', x: 380, y: 80, angle: 90 },
  ],
};

async function load(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

async function blocksOf(spec: TextPageSpec): Promise<{ bytes: Uint8Array; found: PageTextBlocks }> {
  const bytes = await makeTextPdf(spec);
  return { bytes, found: await listTextBlocks(await load(bytes), 1) };
}

function rounded(rect: PdfRect | undefined): number[] {
  if (rect === undefined) return [];
  return [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 1e4) / 1e4);
}

describe('listTextBlocks', () => {
  it('finds each paragraph once, the margin number and the sideways slug apart', async () => {
    const { found } = await blocksOf(PAGE);
    expect(found.uneditable).toBe('none');
    expect(found.blocks).toHaveLength(4);
    const prose = found.blocks.find((block) => block.rect.height > 30 && block.angle === 0);
    // Three 12pt lines at 14pt leading, starting at x=60.
    expect(prose?.rect.x).toBeCloseTo(60, 0);
    expect(prose?.rect.height).toBeGreaterThan(36);
    expect(prose?.rect.height).toBeLessThan(46);
    expect(found.blocks.filter((block) => Math.round(block.angle) === 90)).toHaveLength(1);
  });

  it('keeps its promise: the anchor of an outline opens the paragraph inside it', async () => {
    const { bytes, found } = await blocksOf(PAGE);
    const document = await load(bytes);
    const opened = await Promise.all(
      found.blocks.map((block) => inspectTextAt(document, { page: 1, at: block.anchor }))
    );
    expect(opened.map((block) => block?.text).sort()).toEqual(
      [
        'The parties agree that the closing date is March 3, 2026 unless extended in extraordinary circumstances.',
        'UNRELATED PARAGRAPH BELOW',
        '1',
        'Sideways margin slug',
      ].sort()
    );
    // The outline IS the paragraph's box, not an approximation of it.
    expect(opened.map((block) => rounded(block?.rect))).toEqual(
      found.blocks.map((block) => rounded(block.rect))
    );
  });

  it('outlines text whose size lives in the matrix, not the Tf operand', async () => {
    const { found } = await blocksOf({
      ...PAGE,
      lines: PAGE.lines.slice(0, 4).map((line) => ({ ...line, matrixScale: 12 })),
    });
    expect(found.blocks).toHaveLength(2);
    expect(found.blocks[0]?.rect.width).toBeGreaterThan(200);
  });

  it('says a recognised scan has nothing to edit rather than outlining its hidden text', async () => {
    const { found } = await blocksOf({
      lines: [{ text: 'Recognised words under a scan', x: 60, y: 300, renderMode: 3 }],
    });
    expect(found).toEqual({ page: 1, blocks: [], uneditable: 'scan' });
  });

  it('tells a reusable graphic and a blank page apart', async () => {
    const form = await makeFormTextPdf({ text: 'Inside a form', x: 0, y: 0 }, { x: 60, y: 300 });
    expect((await listTextBlocks(await load(form), 1)).uneditable).toBe('graphic');
    expect((await blocksOf({ lines: [] })).found.uneditable).toBe('blank');
  });

  it('refuses a page the document does not have', async () => {
    const { bytes } = await blocksOf(PAGE);
    await expect(listTextBlocks(await load(bytes), 2)).rejects.toThrow(/there is no page 2/);
  });

  it('reads a page whose list of content streams is an object of its own', async () => {
    // `/Contents 12 0 R` where object 12 is the ARRAY of streams: Judicial Council forms.
    const document = await load(await makeTextPdf({ ...PAGE, splitStreams: true }));
    const page = document.getPage(0);
    const streams = page.node.get(PDFName.Contents);
    if (streams === undefined) throw new Error('The fixture page has no content.');
    page.node.set(PDFName.Contents, document.context.register(streams));
    const found = await listTextBlocks(await load(await document.save()), 1);
    expect(found.blocks).toHaveLength(4);
  });
});
