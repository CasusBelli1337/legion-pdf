/**
 * Comments and redaction: a note on page 9 can quote a name destroyed on page
 * 2, a highlight can sit on the very words destroyed, and a sticky note on a
 * rebuilt page must neither become pixels nor silently vanish.
 */

import { applyWithFixture as applyRedactions } from '@core/redact/raster.testkit';
import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { RedactApplyOptions, RedactionBox } from '@shared/types';
import { forensicHits } from '@core/ops/scrub-forensics.testkit';
import { annotate } from '@core/ops/scrub-plant.testkit';
import { fakePageRaster } from './raster.testkit';
import { RedactionNotVerifiedError } from './types';

const NAME = 'Daniel R. Ashford';
const MARK = { x: 40, y: 180, width: 200, height: 30 };

function note(document: PDFDocument, page: PDFPage, text: string, rect: number[]) {
  return annotate(document, page, {
    Subtype: 'Text',
    Rect: rect,
    Contents: PDFHexString.fromText(text),
    T: PDFString.of('Reviewer'),
  });
}

/** Ten pages; the name is drawn on page 2 and quoted by comments around the file. */
async function reviewedFile(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let index = 1; index <= 10; index += 1) {
    document
      .addPage([300, 300])
      .drawText(index === 2 ? NAME : `Page ${index}`, { x: 50, y: 190, size: 12, font });
  }
  const two = document.getPage(1);
  note(document, two, 'Check the spelling here', [60, 185, 80, 205]);
  note(document, two, 'Remember to call the client', [250, 270, 270, 290]);
  note(document, two, `${NAME} again`, [250, 10, 270, 30]);
  annotate(document, two, {
    Subtype: 'Highlight',
    QuadPoints: [50, 205, 200, 205, 50, 185, 200, 185],
    Contents: PDFString.of(`Highlighted: ${NAME}`),
  });
  note(document, document.getPage(8), `Ask ${NAME} about this`, [20, 20, 40, 40]);
  note(document, document.getPage(4), 'Nothing sensitive here', [20, 20, 40, 40]);
  return document.save();
}

function options(overrides: Partial<RedactApplyOptions> = {}): RedactApplyOptions {
  const box: RedactionBox = {
    id: 'm',
    page: 2,
    rect: MARK,
    sourceMatch: { page: 2, text: NAME, index: 0, quads: [] },
  };
  return { boxes: [box], dpi: 72, reOcr: false, verifyStrings: [NAME], ...overrides };
}

const ports = {
  render: nodeRenderPort,
  rasterize: () =>
    Promise.resolve(fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 72 })),
};

async function notesOn(bytes: Uint8Array, page: number): Promise<string[]> {
  const document = await PDFDocument.load(bytes);
  const annots = document.getPage(page - 1).node.Annots();
  const texts: string[] = [];
  for (let index = 0; annots !== undefined && index < annots.size(); index += 1) {
    const contents = annots.lookup(index)?.toString() ?? '';
    texts.push(contents);
  }
  return texts;
}

describe('redaction and comments', () => {
  it('removes every comment that quotes the redacted name, on any page, and says so', async () => {
    const outcome = await applyRedactions(await reviewedFile(), options(), ports);
    const { bytes, detail } = outcome.result;

    expect(forensicHits(bytes, NAME)).toBe(0);
    expect(detail.carriers).toEqual([]);
    expect(detail.carryOver?.annotationsRemoved).toEqual(
      expect.arrayContaining([
        { kind: 'comment', page: 9, reason: 'quotes-term' },
        { kind: 'comment', page: 2, reason: 'on-redacted-page' },
      ])
    );
  });

  it('takes every note on the rebuilt page with the page, icon and words alike', async () => {
    const outcome = await applyRedactions(await reviewedFile(), options(), ports);
    expect(await notesOn(outcome.result.bytes, 2)).toEqual([]);
    expect(forensicHits(outcome.result.bytes, 'Remember to call the client')).toBe(0);
    expect(forensicHits(outcome.result.bytes, 'Check the spelling here')).toBe(0);
    const onPage = outcome.result.detail.carryOver?.annotationsRemoved.filter(
      (item) => item.reason === 'on-redacted-page'
    );
    expect(onPage).toHaveLength(3);
  });

  it('leaves notes on other pages alone when they quote nothing', async () => {
    const outcome = await applyRedactions(await reviewedFile(), options(), ports);
    expect(forensicHits(outcome.result.bytes, 'Nothing sensitive here')).toBeGreaterThan(0);
  });

  it('keeps quoting comments on kept pages only when asked, and lists them', async () => {
    const outcome = await applyRedactions(
      await reviewedFile(),
      options({ keepQuotingComments: true }),
      ports
    );
    expect(outcome.result.detail.carriers).toContainEqual(
      expect.objectContaining({ kind: 'comment', page: 9, term: NAME })
    );
    expect(forensicHits(outcome.result.bytes, `Ask ${NAME}`)).toBeGreaterThan(0);
  });

  it('refuses the redaction, loudly, when a term survives somewhere it may not', async () => {
    const source = await PDFDocument.load(await reviewedFile());
    source
      .getPage(5)
      .node.set(
        PDFName.of('PieceInfo'),
        source.context.obj({ Word: { Private: PDFString.of(NAME) } })
      );
    const bytes = await source.save();

    await expect(applyRedactions(bytes, options(), ports)).rejects.toThrow(
      RedactionNotVerifiedError
    );
    await expect(applyRedactions(bytes, options(), ports)).rejects.toThrow(
      /1 hidden part of the file still contains "Daniel R. Ashford" \(page 6 private data\)/
    );
  });
});
