/**
 * The two places a term used to hide from the census: an appearance drawn in a
 * font whose codes are not letters, and an attached file the search cannot
 * read. The first is now read through the font; the second is reported as
 * "could not be searched" and removed by default when redacting.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { RedactApplyOptions } from '@shared/types';
import { forensicHits } from '@core/ops/scrub-forensics.testkit';
import { plainDocument } from '@core/ops/scrub-history.testkit';
import { annotate, stream } from '@core/ops/scrub-plant.testkit';
import { findTermCarriers } from './carriers';
import { fakePageRaster } from './raster.testkit';

const TERM = 'Daniel Ashford';

/** A font whose codes 1, 2, 3 … stand for the letters of TERM, via its ToUnicode map. */
function codedFont(document: PDFDocument): ReturnType<typeof stream> {
  const letters = [...new Set(TERM)];
  const entries = letters
    .map((letter, index) => {
      const code = (index + 1).toString(16).padStart(2, '0');
      const unicode = letter.charCodeAt(0).toString(16).padStart(4, '0');
      return `<${code}> <${unicode}>`;
    })
    .join('\n');
  const cmap =
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n' +
    '1 begincodespacerange <00> <FF> endcodespacerange\n' +
    `${letters.length} beginbfchar\n${entries}\nendbfchar\nendcmap end end`;
  return stream(document, cmap, {});
}

function codedHex(): string {
  const letters = [...new Set(TERM)];
  return [...TERM]
    .map((letter) => (letters.indexOf(letter) + 1).toString(16).padStart(2, '0'))
    .join('');
}

async function codedTextBox(): Promise<Uint8Array> {
  return plainDocument((document) => {
    const font = document.context.register(
      document.context.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        ToUnicode: codedFont(document),
      })
    );
    const appearance = stream(document, `BT /C1 10 Tf 2 2 Td <${codedHex()}> Tj ET`, {
      BBox: [0, 0, 120, 20],
      Resources: { Font: { C1: font } },
    });
    annotate(document, document.getPage(0), {
      Subtype: 'FreeText',
      Contents: PDFString.of('typed note'),
      AP: { N: appearance },
    });
  });
}

describe('appearances drawn in coded fonts', () => {
  it('reads the words through the font, where no byte search can see them', async () => {
    const bytes = await codedTextBox();
    expect(forensicHits(bytes, TERM)).toBe(0);
    const hits = findTermCarriers(await PDFDocument.load(bytes), [TERM]);
    expect(hits).toContainEqual(expect.objectContaining({ kind: 'comment', page: 1 }));
  });
});

async function withBinaryAttachment(): Promise<Uint8Array> {
  const zipLike = `PK\u0003\u0004\u0000\u0000${'\u0000\u0001\u0002'.repeat(40)}`;
  return plainDocument(async (document) => {
    const font = await document.embedFont(StandardFonts.Helvetica);
    document.addPage([300, 300]).drawText(TERM, { x: 40, y: 190, size: 12, font });
    const file = stream(document, zipLike, { Type: 'EmbeddedFile' });
    const spec = document.context.obj({
      Type: 'Filespec',
      F: PDFString.of('notes.docx'),
      EF: { F: file },
    });
    annotate(document, document.getPage(0), {
      Subtype: 'FileAttachment',
      FS: spec,
      Name: PDFName.of('Paperclip'),
    });
  });
}

const ports = {
  render: nodeRenderPort,
  rasterize: () =>
    Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 72 })),
};

function markPageTwo(keep: boolean): RedactApplyOptions {
  return {
    boxes: [
      {
        id: 'm',
        page: 2,
        rect: { x: 30, y: 180, width: 240, height: 30 },
        sourceMatch: { page: 2, text: TERM, index: 0, quads: [] },
      },
    ],
    dpi: 72,
    reOcr: false,
    verifyStrings: [TERM],
    keepQuotingComments: keep,
  };
}

describe('attached files that cannot be searched', () => {
  it('are reported as could not be searched, never as clean', async () => {
    const hits = findTermCarriers(await PDFDocument.load(await withBinaryAttachment()), [TERM]);
    expect(hits).toContainEqual(
      expect.objectContaining({ kind: 'attachment', unsearchable: true, page: 1 })
    );
  });

  it('are removed by a redaction unless the attorney keeps them', async () => {
    const removed = await applyRedactions(await withBinaryAttachment(), markPageTwo(false), ports);
    expect(removed.result.detail.carryOver?.annotationsRemoved).toContainEqual({
      kind: 'attachment',
      page: 1,
      reason: 'could-not-search',
    });
    expect(forensicHits(removed.result.bytes, 'notes.docx')).toBe(0);

    const kept = await applyRedactions(await withBinaryAttachment(), markPageTwo(true), ports);
    expect(kept.result.detail.carriers).toContainEqual(
      expect.objectContaining({ kind: 'attachment', unsearchable: true })
    );
  });
});
